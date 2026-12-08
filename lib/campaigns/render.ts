import "server-only";
import { errorMessage } from "@/lib/errors";
import type { ImageModel, LanguageModel } from "ai";
import { after } from "next/server";
import { extendPhoto, generateAdImage } from "@/lib/adapters/image";
import { readAsset, storeImageBytes } from "@/lib/adapters/storage";
import { type AdCopy, composeAd } from "@/lib/creative/compose";
import { toPortrait } from "@/lib/creative/frame";
import { logoTone } from "@/lib/creative/logo-tone";
import { runJob } from "@/lib/jobs";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

/** A version still queued or rendering after this long is marked failed (and can be retried). */
export const RENDER_TIMEOUT_MS = 5 * 60 * 1000;

type RenderDeps = { db?: Db; imageModel?: ImageModel; extendModel?: LanguageModel };

type VersionCopy = {
  headline: string;
  cta: string;
  price_cents: number | null;
  compare_at_cents: number | null;
  currency: string | null;
};
type VersionLayout = { approach: "scene" | "photo"; buttonColor: string; fontFamily: string | null };

async function logoForAd(db: Db, kitId: string) {
  const { data: kit, error } = await db.from("brand_kits").select("logo_asset_id").eq("id", kitId).single();
  if (error) throw error;
  if (!kit.logo_asset_id) return null;
  const { data: asset, error: assetError } = await db
    .from("assets")
    .select("storage_path, mime, width, height")
    .eq("id", kit.logo_asset_id)
    .single();
  if (assetError) throw assetError;
  if (!asset.width || !asset.height) return null;
  const bytes = await readAsset(asset.storage_path, { db });
  return {
    dataUrl: `data:${asset.mime};base64,${Buffer.from(bytes).toString("base64")}`,
    width: asset.width,
    height: asset.height,
    tone: await logoTone(bytes),
  };
}

/** When every ad in the campaign has finished (ready or failed), the campaign is ready for review. */
async function settleCampaign(db: Db, campaignId: string) {
  const { data: ads, error } = await db.from("ads").select("id").eq("campaign_id", campaignId);
  if (error) throw error;
  const { count, error: countError } = await db
    .from("ad_versions")
    .select("id", { count: "exact", head: true })
    .in(
      "ad_id",
      ads.map((a) => a.id),
    )
    .in("status", ["queued", "generating"]);
  if (countError) throw countError;
  if (count === 0) await db.from("campaigns").update({ status: "review" }).eq("id", campaignId).eq("status", "generating");
}

/**
 * Renders one ad version: generate the image from its saved prompt and
 * references, fit it to 9:16, draw the copy, store both files, mark it ready.
 * A version created with a background already set (a copy edit) skips image
 * generation and only redraws the text.
 *
 * Safe to call twice: only a queued or failed version is claimed. The claim
 * is identified by the updated_at it set; if the version was touched since
 * (timed out by sweepStale, then claimed again by a retry), this render no
 * longer owns it and its result is discarded instead of overwriting.
 */
export async function runRender(versionId: string, { db = supabaseAdmin(), imageModel, extendModel }: RenderDeps = {}) {
  const { data: claimed, error: claimError } = await db
    .from("ad_versions")
    .update({ status: "generating", error: null })
    .eq("id", versionId)
    .in("status", ["queued", "failed"])
    .select("*")
    .maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return; // already rendering or done

  const version = claimed;
  const { data: ad, error: adError } = await db.from("ads").select("campaign_id").eq("id", version.ad_id).single();
  if (adError) throw adError;
  const { data: campaign, error: campaignError } = await db
    .from("campaigns")
    .select("id, brand_id")
    .eq("id", ad.campaign_id)
    .single();
  if (campaignError) throw campaignError;
  const brandId = campaign.brand_id;
  const layout = version.layout as VersionLayout;
  const copy = version.copy as VersionCopy;

  try {
    const { data: refs, error: refError } = await db.from("assets").select("id, storage_path").in("id", version.input_asset_ids);
    if (refError) throw refError;
    // Keep the saved order: the first reference is the one to reproduce.
    const references = await Promise.all(
      version.input_asset_ids.map((id) => readAsset(refs.find((r) => r.id === id)!.storage_path, { db })),
    );

    const reused = version.background_asset_id
      ? await db.from("assets").select("id, storage_path").eq("id", version.background_asset_id).single()
      : null;
    if (reused?.error) throw reused.error;

    const background = reused?.data ?? await runJob(
      { brandId, campaignId: campaign.id, adVersionId: version.id, kind: "ad_image", model: version.model },
      async () => {
        const generated =
          layout.approach === "scene"
            ? await generateAdImage({ prompt: version.prompt ?? "", referenceImages: references, model: imageModel })
            : await extendPhoto({ photo: references[0], prompt: version.prompt ?? "", model: extendModel });
        const asset = await storeImageBytes({ brandId, kind: "background", bytes: await toPortrait(generated.bytes) }, { db });
        return {
          result: asset,
          output: { asset_id: asset.id, generation_id: generated.generationId, usage: generated.usage } as Json,
          costUsd: generated.costUsd,
          model: generated.modelId,
        };
      },
      { db },
    );

    const final = await runJob(
      { brandId, campaignId: campaign.id, adVersionId: version.id, kind: "ad_render", model: "next/og" },
      async () => {
        const adCopy: AdCopy = {
          headline: copy.headline,
          cta: copy.cta,
          priceCents: copy.price_cents,
          compareAtCents: copy.compare_at_cents,
          currency: copy.currency,
        };
        const { bytes, fontFamily } = await composeAd({
          background: await readAsset(background.storage_path, { db }),
          copy: adCopy,
          brand: { fontFamily: layout.fontFamily, buttonColor: layout.buttonColor, logo: await logoForAd(db, version.kit_id) },
        });
        const asset = await storeImageBytes({ brandId, kind: "render", bytes }, { db });
        return { result: asset, output: { asset_id: asset.id, font_used: fontFamily } as Json };
      },
      { db },
    );

    const { data: done, error: doneError } = await db
      .from("ad_versions")
      .update({ background_asset_id: background.id, final_asset_id: final.id, status: "ready" })
      .eq("id", version.id)
      .eq("status", "generating")
      .eq("updated_at", version.updated_at)
      .select("id");
    if (doneError) throw doneError;
    if (done.length === 0) console.warn(`[render] version ${version.id} was reclaimed while rendering; result discarded`);
  } catch (e) {
    console.error(`[render] version ${version.id} failed:`, e);
    const { error: failError } = await db
      .from("ad_versions")
      .update({ status: "failed", error: errorMessage(e).slice(0, 500) })
      .eq("id", version.id)
      .eq("status", "generating")
      .eq("updated_at", version.updated_at);
    if (failError) console.error(`[render] could not mark ${version.id} failed:`, failError);
  } finally {
    await settleCampaign(db, campaign.id).catch((e: unknown) => console.error("[render] settle failed:", e));
  }
}

/**
 * Renders in the background after the response is sent. after() is
 * best-effort (no retries, bounded by maxDuration), so sweepStale turns a
 * render that never finished into a retryable failure.
 */
export function startRendersAfterResponse(versionIds: string[]) {
  after(() => Promise.allSettled(versionIds.map((id) => runRender(id))).then(() => undefined));
}

/** Marks versions stuck in queued/generating past the timeout as failed. */
export async function sweepStale(campaignId: string, { db = supabaseAdmin() }: { db?: Db } = {}) {
  const { data: ads, error } = await db.from("ads").select("id").eq("campaign_id", campaignId);
  if (error) throw error;
  if (ads.length === 0) return;
  const cutoff = new Date(Date.now() - RENDER_TIMEOUT_MS).toISOString();
  const { error: updateError } = await db
    .from("ad_versions")
    .update({ status: "failed", error: "Rendering timed out. Try again." })
    .in(
      "ad_id",
      ads.map((a) => a.id),
    )
    .in("status", ["queued", "generating"])
    .lt("updated_at", cutoff);
  if (updateError) throw updateError;
  await settleCampaign(db, campaignId);
}
