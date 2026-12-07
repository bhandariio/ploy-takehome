import { readFileSync } from "node:fs";
import { MockImageModelV4, MockLanguageModelV4 } from "ai/test";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { normalizeShopifyProduct } from "@/lib/adapters/shopify";
import { createCampaign } from "@/lib/campaigns/create";
import { runRender, sweepStale } from "@/lib/campaigns/render";
import { getCampaignView } from "@/lib/campaigns/view";
import type { Json } from "@/lib/supabase/database.types";
import { createTestBrand, localDb } from "@/test/db";
import { fakeFetch } from "@/test/fake-fetch";
import { LOOPY_ORIGIN, loopyProductImage, loopyProductsPage } from "@/test/fixtures/loopy";

const db = localDb();
let brandId: string;
let cleanup: () => Promise<void>;
let productId: string;

// Fonts come from Google at render time; tests serve a local TTF instead.
const ttf = readFileSync(new URL("../../node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf", import.meta.url));
const realFetch = globalThis.fetch;
beforeAll(() => {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://fonts.googleapis.com/")) {
      return new Response("src: url(https://fonts.gstatic.com/test.ttf) format('truetype');", { headers: { "content-type": "text/css" } });
    }
    if (url === "https://fonts.gstatic.com/test.ttf") return new Response(ttf);
    return realFetch(input, init);
  });
});

beforeAll(async () => {
  ({ brand: { id: brandId }, cleanup } = await createTestBrand(db));
  const { error: kitError } = await db.rpc("create_brand_kit", {
    p_brand_id: brandId,
    p_kit: {
      colors: [{ role: "primary", hex: "#8FE8B3" }],
      fonts: [{ family: "Exo2", role: "heading" }],
      voice: "Chatty and upbeat.",
      value_prop: "A grip case that stops drops.",
      audience: "Women 22 to 40.",
      tone_tags: ["playful"],
      created_by: "research",
    } as Json,
  });
  if (kitError) throw kitError;

  const raw = loopyProductsPage().products.find((p) => p.handle === "lace-floral")!;
  const lace = normalizeShopifyProduct(raw, { origin: LOOPY_ORIGIN, currency: "USD" });
  const { data, error } = await db
    .from("products")
    .insert({
      ...lace,
      brand_id: brandId,
      images: lace.images as unknown as NonNullable<Json>,
      variants: lace.variants as unknown as NonNullable<Json>,
      raw: null,
      synced_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  productId = data.id;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await cleanup();
});

const storePhotos = () => fakeFetch(() => new Response(loopyProductImage(), { headers: { "content-type": "image/jpeg" } }));

const concept = (n: number) => ({
  hook: `Hook ${n}`,
  headline: `Headline ${n}`,
  cta: "Shop now",
  scene: `Scene ${n}`,
  variantId: null,
});

const copyModel = () =>
  new MockLanguageModelV4({
    modelId: "anthropic/claude-opus-5.5",
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify({ ads: [concept(1), concept(2), concept(3)] }) }],
      finishReason: { unified: "stop", raw: "end_turn" },
      usage: {
        inputTokens: { total: 2000, noCache: 2000, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 400, text: 400, reasoning: 0 },
      },
      providerMetadata: { gateway: { cost: "0.05" } },
      warnings: [],
    }),
  });

const pngOf = async (width: number, height: number) =>
  new Uint8Array(await sharp({ create: { width, height, channels: 3, background: "#8899aa" } }).png().toBuffer());

const imageModel = async () => {
  const png = await pngOf(1024, 1536);
  return new MockImageModelV4({
    modelId: "openai/gpt-image-2",
    doGenerate: async () => ({
      images: [png],
      warnings: [],
      response: { timestamp: new Date(), modelId: "openai/gpt-image-2", headers: {} },
      providerMetadata: { gateway: { marketCost: "0.024" } } as never,
    }),
  });
};

const extendModel = async () => {
  const png = Buffer.from(await pngOf(768, 1376)).toString("base64");
  return new MockLanguageModelV4({
    modelId: "google/gemini-3-pro-image",
    doGenerate: async () => ({
      content: [{ type: "file", mediaType: "image/png", data: { type: "data", data: png } }],
      finishReason: { unified: "stop", raw: "STOP" },
      usage: {
        inputTokens: { total: 500, noCache: 500, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1300, text: 0, reasoning: 0 },
      },
      providerMetadata: { gateway: { cost: "0.14" } },
      warnings: [],
    }),
  });
};

describe("campaign generation", () => {
  let campaignId: string;
  let versionIds: string[] = [];

  it("plans 3 ads (2 scenes + 1 real photo) with final snapshots, then hands them to rendering", async () => {
    const result = await createCampaign(
      { brandId, name: "Holiday gifting", angle: "Holiday gifting", brief: "Gifts under $50", productIds: [productId] },
      { db, fetch: storePhotos(), model: copyModel(), startRenders: (ids) => (versionIds = ids) },
    );
    campaignId = result.campaignId;

    expect(result.ads.map((a) => a.approach)).toEqual(["scene", "scene", "photo"]);
    expect(versionIds).toEqual(result.ads.map((a) => a.versionId));

    const { data: versions } = await db.from("ad_versions").select("*").in("id", versionIds);
    for (const v of versions!) {
      expect(v).toMatchObject({ version: 1, origin: "generate", status: "queued", width: 1080, height: 1920 });
      expect(v.prompt).toBeTruthy();
      expect(v.copy).toMatchObject({ cta: "Shop now", currency: "USD" });
      expect(v.layout).toMatchObject({ buttonColor: "#8FE8B3", fontFamily: "Exo2" });
    }
    const scene = versions!.find((v) => (v.layout as { approach: string }).approach === "scene")!;
    expect(scene.input_asset_ids).toHaveLength(2); // packshot + lifestyle photo
    expect(scene.model).toBe("openai/gpt-image-2");

    const { data: campaign } = await db.from("campaigns").select("status").eq("id", campaignId).single();
    expect(campaign!.status).toBe("generating");
    const { data: jobs } = await db.from("jobs").select("kind, status, cost_usd").eq("campaign_id", campaignId);
    expect(jobs).toEqual([{ kind: "ad_copy", status: "succeeded", cost_usd: 0.05 }]);
  });

  it("renders every version to a 1080x1920 JPEG and settles the campaign for review", async () => {
    const [img, ext] = [await imageModel(), await extendModel()];
    await Promise.all(versionIds.map((id) => runRender(id, { db, imageModel: img, extendModel: ext })));

    const view = (await getCampaignView(campaignId, { db }))!;
    expect(view.status).toBe("review");
    for (const ad of view.ads) {
      expect(ad.version).toMatchObject({ status: "ready", error: null });
      const bytes = new Uint8Array(await (await realFetch(ad.version!.finalUrl!)).arrayBuffer());
      expect(await sharp(bytes).metadata()).toMatchObject({ format: "jpeg", width: 1080, height: 1920 });
    }
    const { data: jobs } = await db.from("jobs").select("kind, status").eq("campaign_id", campaignId).neq("kind", "ad_copy");
    expect(jobs!.filter((j) => j.status === "succeeded")).toHaveLength(6); // image + render per ad
  });

  it("does not render a finished version twice", async () => {
    const img = await imageModel();
    const spy = vi.spyOn(img, "doGenerate");
    await runRender(versionIds[0], { db, imageModel: img });
    expect(spy).not.toHaveBeenCalled();
  });

  it("records a failure on the version so it can be retried", async () => {
    const result = await createCampaign(
      { brandId, name: "Broken", angle: "Broken", brief: "b", productIds: [productId] },
      { db, fetch: storePhotos(), model: copyModel(), startRenders: () => {} },
    );
    const broken = new MockImageModelV4({
      modelId: "openai/gpt-image-2",
      doGenerate: async () => {
        throw new Error("content policy");
      },
    });
    await runRender(result.ads[0].versionId, { db, imageModel: broken });
    const { data } = await db.from("ad_versions").select("status, error").eq("id", result.ads[0].versionId).single();
    expect(data).toEqual({ status: "failed", error: "content policy" });
  });

  it("times out versions stuck rendering", async () => {
    const result = await createCampaign(
      { brandId, name: "Stuck", angle: "Stuck", brief: "b", productIds: [productId] },
      { db, fetch: storePhotos(), model: copyModel(), startRenders: () => {} },
    );
    // Not stale yet: nothing changes.
    await sweepStale(result.campaignId, { db });
    const { data: fresh } = await db.from("ad_versions").select("status").in("id", result.ads.map((a) => a.versionId));
    expect(fresh!.every((v) => v.status === "queued")).toBe(true);
  });
});
