import { MockImageModelV4 } from "ai/test";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCampaign } from "@/lib/campaigns/create";
import { runRender } from "@/lib/campaigns/render";
import { AdReviewError, approveAdVersion, reviseAd } from "@/lib/campaigns/revise";
import { getCampaignView } from "@/lib/campaigns/view";
import { addRule, deleteRule, listRules, updateRule } from "@/lib/memory/rules";
import {
  copyModel,
  extendModel,
  imageModel,
  jsonModel,
  pngOf,
  realFetch,
  seedKitAndProduct,
  storePhotos,
  stubGoogleFonts,
} from "@/test/campaign-fixtures";
import { createTestBrand, localDb } from "@/test/db";

const db = localDb();
let brandId: string;
let otherBrandId: string;
let productId: string;
const cleanups: (() => Promise<void>)[] = [];

beforeAll(async () => {
  stubGoogleFonts();
  const a = await createTestBrand(db);
  const b = await createTestBrand(db);
  brandId = a.brand.id;
  otherBrandId = b.brand.id;
  cleanups.push(a.cleanup, b.cleanup);
  productId = await seedKitAndProduct(db, brandId);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const c of cleanups) await c();
});

/** Renders queued versions the way after() would, with mocked image models. */
let renderQueue: string[] = [];
const startRenders = (ids: string[]) => renderQueue.push(...ids);
async function renderQueued(background?: string) {
  const [img, ext] = [await imageModel(background), await extendModel()];
  const ids = renderQueue;
  renderQueue = [];
  await Promise.all(ids.map((id) => runRender(id, { db, imageModel: img, extendModel: ext })));
}

const version = async (id: string) => (await db.from("ad_versions").select("*").eq("id", id).single()).data!;
const pixel = async (url: string) => {
  const bytes = new Uint8Array(await (await realFetch(url)).arrayBuffer());
  // Middle of the frame: the generated picture, clear of the drawn text.
  const { data } = await sharp(bytes).extract({ left: 540, top: 960, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  return [...data].join(",");
};

const lessBusy = () =>
  jsonModel(
    "anthropic/claude-haiku-5.5",
    { lasting: true, rule: "Keep backgrounds simple and uncluttered.", imageChange: "Make the background plainer, with fewer props." },
    "0.0004",
  );

describe("ad review", () => {
  let campaignId: string;
  let adIds: string[];

  beforeAll(async () => {
    const result = await createCampaign(
      { brandId, name: "Holiday gifting", angle: "Holiday gifting", brief: "Gifts under $50", productIds: [productId] },
      { db, fetch: storePhotos(), model: copyModel(), startRenders },
    );
    campaignId = result.campaignId;
    adIds = result.ads.map((a) => a.adId);
    await renderQueued();
  });

  it("will not approve a version that has not finished", async () => {
    const queued = await createCampaign(
      { brandId, name: "Queued", angle: "Queued", brief: "b", productIds: [productId] },
      { db, fetch: storePhotos(), model: copyModel(), startRenders: () => {} },
    );
    await expect(approveAdVersion(queued.ads[0].versionId, { db })).rejects.toBeInstanceOf(AdReviewError);
  });

  it("edit_copy keeps the picture and only redraws the text", async () => {
    const v1 = (await getCampaignView(campaignId, { db }))!.ads[0].version!;
    const v1Row = await version(v1.id);

    const result = await reviseAd({ adId: adIds[0], mode: "edit_copy", headline: "Lace that holds on", source: "user" }, { db, startRenders });
    expect(result).toMatchObject({ version: 2, mode: "edit_copy", savedRule: null });

    const v2Row = await version(result.versionId);
    expect(v2Row).toMatchObject({
      origin: "edit",
      parent_version_id: v1.id,
      background_asset_id: v1Row.background_asset_id,
      prompt: v1Row.prompt,
      status: "queued",
    });
    expect(v2Row.copy).toMatchObject({ headline: "Lace that holds on", cta: "Shop now" });

    const img = await imageModel();
    const generate = vi.spyOn(img, "doGenerate");
    renderQueue = [];
    await runRender(result.versionId, { db, imageModel: img });
    expect(generate).not.toHaveBeenCalled();

    const view = (await getCampaignView(campaignId, { db }))!;
    expect(view.ads[0].version).toMatchObject({ number: 2, status: "ready", origin: "edit", headline: "Lace that holds on" });
    expect(view.ads[0].version!.finalUrl).not.toBe(v1.finalUrl);
    const { data: jobs } = await db.from("jobs").select("kind").eq("ad_version_id", result.versionId);
    expect(jobs!.map((j) => j.kind)).toEqual(["ad_render"]);
  });

  it("rejects copy over the limits and edits with nothing to change", async () => {
    await expect(reviseAd({ adId: adIds[0], mode: "edit_copy", headline: "x".repeat(71), source: "user" }, { db, startRenders })).rejects.toThrow();
    await expect(reviseAd({ adId: adIds[0], mode: "edit_copy", source: "user" }, { db, startRenders })).rejects.toBeInstanceOf(AdReviewError);
  });

  it('"less busy backgrounds" becomes a rule, is applied to the next render, and changes the picture', async () => {
    const before = (await getCampaignView(campaignId, { db }))!.ads[1].version!;

    const result = await reviseAd(
      { adId: adIds[1], mode: "regenerate", feedback: "less busy backgrounds please", source: "chat" },
      { db, classifyModel: lessBusy(), startRenders },
    );
    expect(result).toMatchObject({
      version: 2,
      mode: "regenerate",
      savedRule: "Keep backgrounds simple and uncluttered.",
      imageChange: "Make the background plainer, with fewer props.",
    });

    // The rule is in memory, linked to the feedback it came from.
    const rules = await listRules(brandId, { db });
    expect(rules).toHaveLength(1);
    const { data: feedback } = await db.from("feedback").select("*").eq("id", rules[0].sourceFeedbackId!).single();
    expect(feedback).toMatchObject({ body: "less busy backgrounds please", kind: "edit_request", source: "chat", ad_id: adIds[1] });

    // The new version lists the rule and the feedback, and its prompt carries both.
    const v2 = await version(result.versionId);
    expect(v2).toMatchObject({ origin: "regenerate", parent_version_id: before.id, memory_ids: [rules[0].id], feedback_ids: [feedback!.id] });
    expect(v2.prompt).toContain("The brand asked for: Keep backgrounds simple and uncluttered.");
    expect(v2.prompt).toContain("Change from the previous version: Make the background plainer, with fewer props.");

    const { data: classifyJobs } = await db.from("jobs").select("status, cost_usd, model").eq("kind", "feedback_classify").eq("brand_id", brandId);
    expect(classifyJobs).toEqual([{ status: "succeeded", cost_usd: 0.0004, model: "anthropic/claude-haiku-5.5" }]);

    await renderQueued("#f2efe9"); // the "plainer" picture
    const view = (await getCampaignView(campaignId, { db }))!;
    const after = view.ads[1].version!;
    expect(after).toMatchObject({
      number: 2,
      status: "ready",
      feedback: "less busy backgrounds please",
      rules: ["Keep backgrounds simple and uncluttered."],
    });
    expect(await pixel(after.finalUrl!)).not.toBe(await pixel(before.finalUrl!));
    expect(view.ads[1].history.map((v) => v.number)).toEqual([2, 1]);
  });

  it("does not save the same lasting preference twice", async () => {
    await reviseAd({ adId: adIds[2], mode: "regenerate", feedback: "again, less busy", source: "user" }, { db, classifyModel: lessBusy(), startRenders });
    expect(await listRules(brandId, { db })).toHaveLength(1);
    await renderQueued();
  });

  it("applies memory to every new campaign", async () => {
    const result = await createCampaign(
      { brandId, name: "Next", angle: "Next", brief: "b", productIds: [productId] },
      { db, fetch: storePhotos(), model: copyModel(), startRenders: () => {} },
    );
    const [rule] = await listRules(brandId, { db });
    const v = await version(result.ads[0].versionId);
    expect(v.memory_ids).toEqual([rule.id]);
    expect(v.prompt).toContain(rule.rule);
  });

  it("will not revise an ad that is still rendering", async () => {
    await reviseAd({ adId: adIds[0], mode: "regenerate", source: "user" }, { db, startRenders });
    await expect(reviseAd({ adId: adIds[0], mode: "regenerate", source: "user" }, { db, startRenders })).rejects.toThrow(/still rendering/);
    await renderQueued();
  });

  it("will not touch another brand's ad", async () => {
    await expect(
      reviseAd({ adId: adIds[0], brandId: otherBrandId, mode: "regenerate", source: "chat" }, { db, startRenders }),
    ).rejects.toThrow("not found");
  });

  it("approves versions and readies the campaign once every ad is approved", async () => {
    const view = (await getCampaignView(campaignId, { db }))!;
    await approveAdVersion(view.ads[0].version!.id, { db });

    const { data: ad } = await db.from("ads").select("status, approved_version_id").eq("id", adIds[0]).single();
    expect(ad).toEqual({ status: "approved", approved_version_id: view.ads[0].version!.id });
    expect((await db.from("campaigns").select("status").eq("id", campaignId).single()).data!.status).toBe("review");

    for (const a of view.ads.slice(1)) await approveAdVersion(a.version!.id, { db });
    expect((await db.from("campaigns").select("status").eq("id", campaignId).single()).data!.status).toBe("ready");
    const { count } = await db.from("feedback").select("*", { count: "exact", head: true }).eq("campaign_id", campaignId).eq("kind", "approve");
    expect(count).toBe(3);
  });

  it("a new version of an approved ad goes back to review, keeping the earlier approval", async () => {
    const approvedId = (await db.from("ads").select("approved_version_id").eq("id", adIds[0]).single()).data!.approved_version_id;
    await reviseAd({ adId: adIds[0], mode: "edit_copy", cta: "Get yours", source: "user" }, { db, startRenders });
    const { data: ad } = await db.from("ads").select("status, approved_version_id").eq("id", adIds[0]).single();
    expect(ad).toEqual({ status: "in_review", approved_version_id: approvedId });
    await renderQueued();
    expect((await db.from("campaigns").select("status").eq("id", campaignId).single()).data!.status).toBe("review");
  });
});

describe("render ownership", () => {
  it("discards a render that lost its claim (timed out, then retried) instead of overwriting", async () => {
    const created = await createCampaign(
      { brandId, name: "Race", angle: "Race", brief: "b", productIds: [productId] },
      { db, fetch: storePhotos(), model: copyModel(), startRenders: () => {} },
    );
    const id = created.ads[0].versionId;

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const png = await pngOf(1024, 1536);
    const slow = new MockImageModelV4({
      modelId: "openai/gpt-image-2",
      doGenerate: async () => {
        await gate;
        return { images: [png], warnings: [], response: { timestamp: new Date(), modelId: "openai/gpt-image-2", headers: {} } };
      },
    });

    const first = runRender(id, { db, imageModel: slow });
    await vi.waitFor(async () => expect((await version(id)).status).toBe("generating"));

    // sweepStale times it out, then a retry claims it again (new updated_at).
    await db.from("ad_versions").update({ status: "failed", error: "Rendering timed out." }).eq("id", id);
    await db.from("ad_versions").update({ status: "generating", error: null }).eq("id", id).eq("status", "failed");

    release();
    await first;
    expect(await version(id)).toMatchObject({ status: "generating", final_asset_id: null });
  });
});

describe("memory rules", () => {
  it("adds, edits, switches off and deletes rules, scoped to the brand", async () => {
    const id = await addRule(brandId, "  Never show faces.  ", { db });
    expect((await listRules(brandId, { db })).find((r) => r.id === id)).toMatchObject({ rule: "Never show faces.", active: true, sourceFeedbackId: null });

    await updateRule(brandId, id, { rule: "Never show faces or hands.", active: false }, { db });
    expect((await listRules(brandId, { db })).find((r) => r.id === id)).toMatchObject({ rule: "Never show faces or hands.", active: false });

    await expect(updateRule(otherBrandId, id, { active: true }, { db })).rejects.toThrow("not found");
    await expect(addRule(brandId, "   ", { db })).rejects.toThrow("empty");

    await deleteRule(otherBrandId, id, { db }); // another brand: no effect
    expect((await listRules(brandId, { db })).some((r) => r.id === id)).toBe(true);
    await deleteRule(brandId, id, { db });
    expect((await listRules(brandId, { db })).some((r) => r.id === id)).toBe(false);
  });
});
