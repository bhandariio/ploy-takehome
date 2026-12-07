import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inspectImage, publicAssetUrl, storeDataUrlImage, storeImageBytes, storeRemoteImage } from "@/lib/adapters/storage";
import { createTestBrand, localDb } from "@/test/db";
import { fakeFetch, html } from "@/test/fake-fetch";
import { loopyProductImage } from "@/test/fixtures/loopy";

const db = localDb();
let brandId: string;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  ({ brand: { id: brandId }, cleanup } = await createTestBrand(db));
});
afterAll(() => cleanup());

const jpeg = loopyProductImage();
const imageFetch = () => fakeFetch(() => new Response(jpeg, { headers: { "content-type": "image/jpeg" } }));

describe("storeRemoteImage", () => {
  it("downloads once, uploads to the public bucket and records dimensions", async () => {
    const fetch = imageFetch();
    const sourceUrl = "https://cdn.shopify.com/s/files/watchband.jpg?v=1";

    const asset = await storeRemoteImage({ brandId, kind: "product_image", sourceUrl }, { db, fetch });
    expect(asset).toMatchObject({
      brand_id: brandId,
      kind: "product_image",
      source_url: sourceUrl,
      mime: "image/jpeg",
      width: 200,
      bytes: jpeg.byteLength,
    });
    expect(asset.storage_path).toMatch(new RegExp(`^${brandId}/product_image/[0-9a-f-]+\\.jpg$`));

    const res = await globalThis.fetch(publicAssetUrl(asset.storage_path, { db }));
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(jpeg);

    // Second call: same row, no download.
    const again = await storeRemoteImage({ brandId, kind: "product_image", sourceUrl }, { db, fetch });
    expect(again.id).toBe(asset.id);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("converges concurrent first calls on one row and one file", async () => {
    const sourceUrl = "https://cdn.shopify.com/s/files/race.jpg";
    const assets = await Promise.all(
      Array.from({ length: 5 }, () => storeRemoteImage({ brandId, kind: "product_image", sourceUrl }, { db, fetch: imageFetch() })),
    );
    expect(new Set(assets.map((a) => a.id)).size).toBe(1);

    const { data: rows } = await db.from("assets").select("id").eq("brand_id", brandId).eq("source_url", sourceUrl);
    expect(rows).toHaveLength(1);
    const { data: files } = await db.storage.from("assets").list(`${brandId}/product_image`);
    const paths = new Set(files!.map((f) => `${brandId}/product_image/${f.name}`));
    expect(paths.has(assets[0].storage_path)).toBe(true);
    // Losers removed their uploads: only the two winners (this test + previous) remain.
    expect(paths.size).toBe(2);
  });

  it("rejects a non-image response without writing anything", async () => {
    const sourceUrl = "https://shop.test/not-an-image";
    await expect(
      storeRemoteImage({ brandId, kind: "logo", sourceUrl }, { db, fetch: fakeFetch(() => html("<html/>")) }),
    ).rejects.toThrow(/not a supported image/);
    const { data } = await db.from("assets").select("id").eq("source_url", sourceUrl);
    expect(data).toEqual([]);
  });

  it("surfaces download errors", async () => {
    await expect(
      storeRemoteImage(
        { brandId, kind: "logo", sourceUrl: "https://shop.test/gone.png" },
        { db, fetch: fakeFetch(() => undefined) },
      ),
    ).rejects.toThrow(/HTTP 404/);
  });
});

describe("storeDataUrlImage", () => {
  // Shaped like the inline SVG logo Firecrawl reported for allbirds.com: ~15 KB
  // of percent-encoded SVG, far too long to be an index key.
  const path = `M0 0h1${"l1 1".repeat(3500)}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="74" height="24" viewBox="0 0 74 24"><path d="${path}"/></svg>`;
  const dataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

  it("stores a large inline SVG once, keyed by a hash of its bytes", async () => {
    expect(dataUrl.length).toBeGreaterThan(14_000);
    const first = await storeDataUrlImage({ brandId, kind: "logo", dataUrl }, { db });
    expect(first).toMatchObject({ kind: "logo", mime: "image/svg+xml", width: 74, height: 24 });
    expect(first.source_url).toMatch(/^data:sha256,[0-9a-f]{64}$/);

    const again = await storeDataUrlImage({ brandId, kind: "logo", dataUrl }, { db });
    expect(again.id).toBe(first.id);
  });

  it("decodes base64 data URLs", async () => {
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const asset = await storeDataUrlImage({ brandId, kind: "logo", dataUrl: `data:image/png;base64,${png}` }, { db });
    expect(asset).toMatchObject({ mime: "image/png", width: 1, height: 1 });
  });
});

describe("storeImageBytes", () => {
  it("stores generated images as separate assets", async () => {
    const a = await storeImageBytes({ brandId, kind: "background", bytes: jpeg }, { db });
    const b = await storeImageBytes({ brandId, kind: "background", bytes: jpeg }, { db });
    expect(a.id).not.toBe(b.id);
    expect(a).toMatchObject({ source_url: null, kind: "background", mime: "image/jpeg" });
  });
});

describe("inspectImage", () => {
  it("reads type from bytes, not headers", () => {
    expect(inspectImage(jpeg)).toMatchObject({ mime: "image/jpeg", ext: "jpg", width: 200 });
    expect(() => inspectImage(new TextEncoder().encode("<html/>"))).toThrow();
  });
});
