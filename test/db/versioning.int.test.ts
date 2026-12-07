import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestBrand, localDb, localPublicDb } from "@/test/db";

const db = localDb();
let brandId: string;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  ({ brand: { id: brandId }, cleanup } = await createTestBrand(db));
});
afterAll(() => cleanup());

const createKit = (kit: Record<string, unknown> = {}) =>
  db.rpc("create_brand_kit", { p_brand_id: brandId, p_kit: { created_by: "research", ...kit } });

describe("create_brand_kit", () => {
  it("assigns consecutive versions under concurrency and points the brand at the newest", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => createKit({ voice: `v${i}` })));
    for (const r of results) expect(r.error).toBeNull();

    const versions = results.map((r) => r.data!.version).sort((a, b) => a - b);
    expect(versions).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    const { data: brand } = await db.from("brands").select("current_kit_id").eq("id", brandId).single();
    const newest = results.find((r) => r.data!.version === 8)!.data!;
    expect(brand!.current_kit_id).toBe(newest.id);
  });

  it("applies column defaults for omitted fields", async () => {
    const { data, error } = await createKit({ colors: [{ role: "primary", hex: "#8FE8B3" }] });
    expect(error).toBeNull();
    expect(data).toMatchObject({ fonts: [], tone_tags: [], field_meta: {}, colors: [{ role: "primary", hex: "#8FE8B3" }] });
  });

  it("rejects unknown fields instead of silently dropping them", async () => {
    const { error } = await createKit({ colour: "#fff" });
    expect(error?.message).toMatch(/unknown fields: colour/);
  });

  it("rejects a missing brand", async () => {
    const { error } = await db.rpc("create_brand_kit", {
      p_brand_id: crypto.randomUUID(),
      p_kit: { created_by: "research" },
    });
    expect(error?.message).toMatch(/not found/);
  });
});

describe("create_ad_version", () => {
  let adId: string;
  let kitId: string;

  beforeAll(async () => {
    kitId = (await createKit()).data!.id;
    const { data: product } = await db
      .from("products")
      .insert({ brand_id: brandId, source: "shopify", external_id: "1", title: "Daisies" })
      .select()
      .single();
    const { data: campaign } = await db.from("campaigns").insert({ brand_id: brandId, name: "Spring" }).select().single();
    const { data: ad } = await db
      .from("ads")
      .insert({ campaign_id: campaign!.id, product_id: product!.id })
      .select()
      .single();
    adId = ad!.id;
  });

  const createVersion = (v: Record<string, unknown> = {}) =>
    db.rpc("create_ad_version", { p_ad_id: adId, p_version: { origin: "generate", kit_id: kitId, ...v } });

  it("assigns consecutive versions under concurrency, with defaults", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => createVersion()));
    for (const r of results) expect(r.error).toBeNull();
    expect(results.map((r) => r.data!.version).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(results[0].data).toMatchObject({ status: "queued", format: "9:16", width: 1080, height: 1920 });
  });

  it("stores snapshots and links to a parent of the same ad", async () => {
    const parent = (await createVersion()).data!;
    const variant = { id: "43287526015159", title: "Righty", price_cents: 3599, compare_at_cents: 3999, image_url: "https://x" };
    const { data, error } = await createVersion({
      origin: "edit",
      parent_version_id: parent.id,
      variant,
      copy: { headline: "Stop the drop" },
      feedback_ids: [crypto.randomUUID()],
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ parent_version_id: parent.id, variant, copy: { headline: "Stop the drop" } });
    expect(data!.feedback_ids).toHaveLength(1);
  });

  it("rejects unknown fields", async () => {
    const { error } = await createVersion({ headline: "x" });
    expect(error?.message).toMatch(/unknown fields: headline/);
  });
});

describe("function privileges", () => {
  it("cannot be called with the publishable key", async () => {
    const anon = localPublicDb();
    const { error } = await anon.rpc("create_brand_kit", { p_brand_id: brandId, p_kit: { created_by: "research" } });
    expect(error?.code).toBe("42501"); // permission denied
  });
});
