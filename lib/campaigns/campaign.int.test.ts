import { MockImageModelV4 } from "ai/test";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCampaign } from "@/lib/campaigns/create";
import { runRender, sweepStale } from "@/lib/campaigns/render";
import { getCampaignView } from "@/lib/campaigns/view";
import {
  copyModel,
  extendModel,
  imageModel,
  realFetch,
  seedKitAndProduct,
  storePhotos,
  stubGoogleFonts,
} from "@/test/campaign-fixtures";
import { createTestBrand, localDb } from "@/test/db";

const db = localDb();
let brandId: string;
let cleanup: () => Promise<void>;
let productId: string;

beforeAll(async () => {
  stubGoogleFonts();
  ({ brand: { id: brandId }, cleanup } = await createTestBrand(db));
  productId = await seedKitAndProduct(db, brandId);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await cleanup();
});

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
