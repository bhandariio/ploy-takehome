import "server-only";
import { type Asset, storeImageBytes } from "@/lib/adapters/storage";
import { type KitChange, type KitFieldMeta, type KitValues, diffKit, markUserFields } from "@/lib/kit/model";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import type { Brand, BrandKit } from "@/lib/research/types";

export class KitConflictError extends Error {
  constructor() {
    super("The brand kit changed since you opened it. Reload to see the latest version.");
    this.name = "KitConflictError";
  }
}

export type ConfirmKitResult = {
  kit: BrandKit;
  /** Empty when the user confirmed the kit as-is (no new version). */
  changes: KitChange[];
};

export function kitValues(kit: BrandKit): KitValues {
  return {
    logo_asset_id: kit.logo_asset_id,
    colors: kit.colors as KitValues["colors"],
    fonts: kit.fonts as KitValues["fonts"],
    voice: kit.voice ?? "",
    value_prop: kit.value_prop ?? "",
    audience: kit.audience ?? "",
    tone_tags: kit.tone_tags,
  };
}

/**
 * Confirms the brand kit the user reviewed, atomically (confirm_brand_kit).
 * Unchanged: the current version is confirmed as-is. Changed: a new version
 * is saved with the edited fields marked as the user's, and each change is
 * recorded as feedback. Either way the brand becomes ready.
 *
 * `baseKitId` is the version the user was editing; if the brand has moved on
 * since (another tab, a re-run of research), nothing is saved.
 */
export async function confirmKit(
  input: { brandId: string; baseKitId: string; values: KitValues },
  { db = supabaseAdmin() }: { db?: Db } = {},
): Promise<ConfirmKitResult> {
  const { data: base, error: kitError } = await db
    .from("brand_kits")
    .select("*")
    .eq("id", input.baseKitId)
    .eq("brand_id", input.brandId)
    .maybeSingle();
  if (kitError) throw kitError;
  if (!base) throw new KitConflictError();

  const changes = diffKit(kitValues(base), input.values);
  const { data: kit, error } = await db.rpc("confirm_brand_kit", {
    p_brand_id: input.brandId,
    p_base_kit_id: input.baseKitId,
    // null confirms the base version as-is.
    p_kit: (changes.length > 0
      ? {
          ...input.values,
          field_meta: markUserFields(base.field_meta as KitFieldMeta, changes),
          research_raw: base.research_raw,
          created_by: "user",
        }
      : null) as Json,
    p_changes: changes.map((c) => c.summary),
  });
  if (error) {
    if (error.code === "PT409") throw new KitConflictError();
    throw error;
  }
  return { kit, changes };
}

export const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/svg+xml"]);

/** Stores an uploaded logo for the brand; the kit points at it once confirmed. */
export async function uploadLogo(
  input: { brand: Pick<Brand, "id">; file: File },
  { db = supabaseAdmin() }: { db?: Db } = {},
): Promise<Asset> {
  if (input.file.size > MAX_LOGO_BYTES) throw new Error("Logos must be 5 MB or smaller.");
  if (!LOGO_TYPES.has(input.file.type)) throw new Error("Upload a PNG, JPG, WebP or SVG.");
  const bytes = new Uint8Array(await input.file.arrayBuffer());
  return storeImageBytes({ brandId: input.brand.id, kind: "logo", bytes }, { db });
}
