import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KitConflictError, confirmKit, kitValues } from "@/lib/kit/confirm";
import type { KitValues } from "@/lib/kit/model";
import type { Json } from "@/lib/supabase/database.types";
import { createTestBrand, localDb } from "@/test/db";

const db = localDb();
let brandId: string;
let cleanup: () => Promise<void>;
let otherCleanup: () => Promise<void>;
let otherBrandId: string;

beforeAll(async () => {
  ({ brand: { id: brandId }, cleanup } = await createTestBrand(db));
  ({ brand: { id: otherBrandId }, cleanup: otherCleanup } = await createTestBrand(db));
  const { error } = await db.from("brands").update({ status: "needs_review" }).eq("id", brandId);
  if (error) throw error;
});
afterAll(async () => {
  await cleanup();
  await otherCleanup();
});

const researched: KitValues = {
  logo_asset_id: null,
  colors: [{ role: "primary", hex: "#8FE8B3" }],
  fonts: [{ family: "Exo2", role: "heading" }],
  voice: "Chatty and upbeat.",
  value_prop: "A grip case that stops drops.",
  audience: "Style-conscious iPhone owners.",
  tone_tags: ["playful"],
};

async function seedKit() {
  const { data, error } = await db.rpc("create_brand_kit", {
    p_brand_id: brandId,
    p_kit: {
      ...researched,
      field_meta: { audience: { source: "inferred", evidence: "Imagery", confidence: null } },
      research_raw: { catalog: { product_count: 3 } },
      created_by: "research",
    } as Json,
  });
  if (error) throw error;
  return data;
}

const brandRow = async () => (await db.from("brands").select("status, current_kit_id").eq("id", brandId).single()).data!;
const feedbackRows = async () =>
  (await db.from("feedback").select("source, kind, body").eq("brand_id", brandId).order("created_at")).data!;

describe("confirmKit", () => {
  it("confirms an unchanged kit without a new version", async () => {
    const kit = await seedKit();
    const result = await confirmKit({ brandId, baseKitId: kit.id, values: kitValues(kit) }, { db });

    expect(result.changes).toEqual([]);
    expect(result.kit.id).toBe(kit.id);
    expect(await brandRow()).toEqual({ status: "ready", current_kit_id: kit.id });
    expect(await feedbackRows()).toEqual([]);
  });

  it("saves edits as a new version marked as the user's, with feedback", async () => {
    const base = (await brandRow()).current_kit_id!;
    const result = await confirmKit(
      { brandId, baseKitId: base, values: { ...researched, audience: "Busy parents.", tone_tags: ["playful", "warm"] } },
      { db },
    );

    expect(result.kit).toMatchObject({ version: 2, created_by: "user", audience: "Busy parents.", tone_tags: ["playful", "warm"] });
    expect(result.kit.field_meta).toMatchObject({ audience: { source: "user" } });
    expect(result.kit.research_raw).toEqual({ catalog: { product_count: 3 } });
    expect(result.changes.map((c) => c.field)).toEqual(["audience", "tone_tags"]);
    expect((await brandRow()).current_kit_id).toBe(result.kit.id);
    expect(await feedbackRows()).toEqual([
      { source: "user", kind: "comment", body: 'Brand kit v2: Audience changed to "Busy parents."' },
      { source: "user", kind: "comment", body: "Brand kit v2: Tone set to playful, warm" },
    ]);
  });

  it("rejects an edit made against an older version", async () => {
    const { data: v1 } = await db.from("brand_kits").select("id").eq("brand_id", brandId).eq("version", 1).single();
    await expect(confirmKit({ brandId, baseKitId: v1!.id, values: researched }, { db })).rejects.toBeInstanceOf(KitConflictError);
  });

  it("rejects a logo that belongs to another brand", async () => {
    const { data: foreign, error } = await db
      .from("assets")
      .insert({ brand_id: otherBrandId, kind: "logo", storage_path: `${otherBrandId}/logo/x.png`, mime: "image/png" })
      .select("id")
      .single();
    if (error) throw error;
    const base = (await brandRow()).current_kit_id!;
    await expect(
      confirmKit({ brandId, baseKitId: base, values: { ...researched, logo_asset_id: foreign.id } }, { db }),
    ).rejects.toThrow("does not belong");
    // Nothing half-written: no new version, no feedback.
    const { count } = await db.from("brand_kits").select("*", { count: "exact", head: true }).eq("brand_id", brandId);
    expect(count).toBe(2);
    expect(await feedbackRows()).toHaveLength(2);
  });

  it("lets only one of two simultaneous edits of the same version win", async () => {
    const base = (await brandRow()).current_kit_id!;
    const results = await Promise.allSettled([
      confirmKit({ brandId, baseKitId: base, values: { ...researched, voice: "Tab A voice." } }, { db }),
      confirmKit({ brandId, baseKitId: base, values: { ...researched, voice: "Tab B voice." } }, { db }),
    ]);

    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r) => r.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect((lost[0] as PromiseRejectedResult).reason).toBeInstanceOf(KitConflictError);

    const winner = (won[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof confirmKit>>>).value.kit;
    expect(winner.version).toBe(3);
    expect((await brandRow()).current_kit_id).toBe(winner.id);
    const { count } = await db.from("brand_kits").select("*", { count: "exact", head: true }).eq("brand_id", brandId);
    expect(count).toBe(3);
  });
});
