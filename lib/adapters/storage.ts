import "server-only";
import { createHash } from "node:crypto";
import { imageSize } from "image-size";
import { type FetchOptions, HttpError, assertOk, fetchWithRetry } from "@/lib/http";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Files in the public `assets` bucket, one `assets` row per file.
 *
 * Remote images (product photos, logos) are copied once per brand: the
 * (brand_id, source_url) unique key makes a repeat call return the existing
 * row without downloading, and concurrent first calls converge on one row.
 */

export const ASSETS_BUCKET = "assets";
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024; // matches the bucket limit

export type Asset = Database["public"]["Tables"]["assets"]["Row"];
export type AssetKind = "logo" | "product_image" | "site_image" | "background" | "render" | "upload";

type Deps = { db?: Db };

const MIME_BY_TYPE: Record<string, { mime: string; ext: string }> = {
  png: { mime: "image/png", ext: "png" },
  jpg: { mime: "image/jpeg", ext: "jpg" },
  webp: { mime: "image/webp", ext: "webp" },
  gif: { mime: "image/gif", ext: "gif" },
  svg: { mime: "image/svg+xml", ext: "svg" },
  avif: { mime: "image/avif", ext: "avif" },
  heif: { mime: "image/heic", ext: "heic" },
};

/** Reads type and dimensions from the bytes themselves, not from headers. */
export function inspectImage(bytes: Uint8Array): { mime: string; ext: string; width: number | null; height: number | null } {
  let info: ReturnType<typeof imageSize>;
  try {
    info = imageSize(bytes);
  } catch {
    throw new Error("not a supported image");
  }
  const kind = info.type ? MIME_BY_TYPE[info.type] : undefined;
  if (!kind) throw new Error(`unsupported image type: ${info.type ?? "unknown"}`);
  return { ...kind, width: info.width || null, height: info.height || null };
}

export function publicAssetUrl(storagePath: string, { db = supabaseAdmin() }: Deps = {}): string {
  return db.storage.from(ASSETS_BUCKET).getPublicUrl(storagePath).data.publicUrl;
}

async function findBySource(db: Db, brandId: string, sourceUrl: string): Promise<Asset | null> {
  const { data, error } = await db
    .from("assets")
    .select("*")
    .eq("brand_id", brandId)
    .eq("source_url", sourceUrl)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function upload(db: Db, path: string, bytes: Uint8Array, mime: string): Promise<void> {
  const { error } = await db.storage.from(ASSETS_BUCKET).upload(path, bytes, {
    contentType: mime,
    cacheControl: "31536000", // paths are unique per file, so content never changes
    upsert: false,
  });
  if (error) throw error;
}

async function removeQuietly(db: Db, path: string): Promise<void> {
  const { error } = await db.storage.from(ASSETS_BUCKET).remove([path]);
  if (error) console.error(`[storage] failed to remove orphan ${path}:`, error);
}

async function download(url: string, fetchOpts: FetchOptions): Promise<Uint8Array> {
  const res = await fetchWithRetry(url, { ...fetchOpts, init: { headers: { accept: "image/*" } } });
  await assertOk(res, url);
  const declared = Number(res.headers.get("content-length"));
  if (declared > MAX_IMAGE_BYTES) {
    await res.body?.cancel();
    throw new HttpError(`${url} is larger than ${MAX_IMAGE_BYTES} bytes`, url, res.status);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new HttpError(`${url} is larger than ${MAX_IMAGE_BYTES} bytes`, url, res.status);
  }
  return bytes;
}

type StoreInput = {
  brandId: string;
  productId?: string | null;
  kind: AssetKind;
};

/** Copies a remote image into Storage once per brand and returns its asset row. */
export async function storeRemoteImage(
  input: StoreInput & { sourceUrl: string },
  { db = supabaseAdmin(), ...fetchOpts }: Deps & FetchOptions = {},
): Promise<Asset> {
  const existing = await findBySource(db, input.brandId, input.sourceUrl);
  if (existing) return existing;

  const bytes = await download(input.sourceUrl, fetchOpts);
  return insertAsset(db, input, bytes, input.sourceUrl);
}

/** Bytes of a stored file. */
export async function readAsset(storagePath: string, { db = supabaseAdmin() }: Deps = {}): Promise<Uint8Array> {
  const { data, error } = await db.storage.from(ASSETS_BUCKET).download(storagePath);
  if (error) throw error;
  return new Uint8Array(await data.arrayBuffer());
}

/** Bytes of a `data:` URL (base64 or percent-encoded). */
export function decodeDataUrl(url: string): Uint8Array {
  const match = /^data:([^,]*),([\s\S]*)$/.exec(url);
  if (!match) throw new Error("not a data: URL");
  const bytes = /;base64$/i.test(match[1])
    ? Buffer.from(match[2], "base64")
    : Buffer.from(decodeURIComponent(match[2]), "utf8");
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error(`inline image is larger than ${MAX_IMAGE_BYTES} bytes`);
  return new Uint8Array(bytes);
}

/**
 * Images embedded in a page as `data:` URLs, e.g. an inline SVG logo. The URL
 * itself can be tens of kilobytes, too long to be a lookup key, so the copy is
 * keyed by a hash of its bytes: storing the same image again reuses it.
 */
export async function storeDataUrlImage(
  input: StoreInput & { dataUrl: string },
  { db = supabaseAdmin() }: Deps = {},
): Promise<Asset> {
  const bytes = decodeDataUrl(input.dataUrl);
  const sourceKey = `data:sha256,${createHash("sha256").update(bytes).digest("hex")}`;
  const existing = await findBySource(db, input.brandId, sourceKey);
  if (existing) return existing;
  return insertAsset(db, input, bytes, sourceKey);
}

/** Stores bytes we produced (generated scenes, renders, uploads). */
export async function storeImageBytes(
  input: StoreInput & { bytes: Uint8Array },
  { db = supabaseAdmin() }: Deps = {},
): Promise<Asset> {
  return insertAsset(db, input, input.bytes, null);
}

async function insertAsset(db: Db, input: StoreInput, bytes: Uint8Array, sourceUrl: string | null): Promise<Asset> {
  const image = inspectImage(bytes);
  const id = crypto.randomUUID();
  const path = `${input.brandId}/${input.kind}/${id}.${image.ext}`;
  await upload(db, path, bytes, image.mime);

  const row = {
    id,
    brand_id: input.brandId,
    product_id: input.productId ?? null,
    kind: input.kind,
    storage_path: path,
    source_url: sourceUrl,
    mime: image.mime,
    width: image.width,
    height: image.height,
    bytes: bytes.byteLength,
  };

  // ignoreDuplicates: if a concurrent call stored this source_url first, we
  // get no row back, drop our copy and return theirs.
  const { data, error } = await db
    .from("assets")
    .upsert(row, { onConflict: "brand_id,source_url", ignoreDuplicates: true })
    .select()
    .maybeSingle();
  if (error) {
    await removeQuietly(db, path);
    throw error;
  }
  if (data) return data;

  await removeQuietly(db, path);
  const winner = sourceUrl ? await findBySource(db, input.brandId, sourceUrl) : null;
  if (!winner) throw new Error(`asset insert for ${sourceUrl ?? path} returned no row`);
  return winner;
}
