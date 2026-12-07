import "server-only";
import type { LanguageModel } from "ai";
import { z } from "zod";
import { type Approach, conceptSchema } from "@/lib/campaigns/plan";
import { pickButtonColor, pickHeadlineFont } from "@/lib/creative/brand-style";
import { adImagePrompt, brandCues } from "@/lib/creative/prompts";
import type { KitColor, KitFont } from "@/lib/kit/model";
import { type FeedbackOutcome, activeRules, learnFromFeedback } from "@/lib/memory/rules";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

/**
 * Review actions on an ad: new versions from feedback or copy edits, and
 * approval. Every change is a new immutable version whose parent is the
 * version it was made from; the ad's earlier versions stay as they were.
 */

export class AdReviewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdReviewError";
  }
}

export type ReviseMode = "regenerate" | "edit_copy";

/** Same limits the planner's copy is held to. */
export const copyEditSchema = z.object({
  headline: conceptSchema.shape.headline.optional(),
  cta: conceptSchema.shape.cta.optional(),
});

export type ReviseInput = {
  adId: string;
  /** When set, the ad must belong to this brand (the chat agent passes its brand). */
  brandId?: string;
  mode: ReviseMode;
  /** The user's words. Saved as feedback, and lasting preferences become memory rules. */
  feedback?: string | null;
  headline?: string;
  cta?: string;
  source: "user" | "chat";
};

export type ReviseResult = {
  adId: string;
  campaignId: string;
  versionId: string;
  version: number;
  mode: ReviseMode;
  savedRule: string | null;
  imageChange: string | null;
};

type Deps = {
  db?: Db;
  /** Overrides models.classify (tests pass a mock). */
  classifyModel?: LanguageModel;
  startRenders: (versionIds: string[]) => void;
};

type VersionCopy = { headline: string; cta: string; [key: string]: unknown };
type VersionLayout = { approach: Approach; buttonColor: string; fontFamily: string | null };

export async function reviseAd(input: ReviseInput, { db = supabaseAdmin(), classifyModel, startRenders }: Deps): Promise<ReviseResult> {
  const feedback = input.feedback?.trim() || null;
  const copyEdit = copyEditSchema.parse({
    headline: input.headline?.trim() || undefined,
    cta: input.cta?.trim() || undefined,
  });
  if (input.mode === "edit_copy" && !copyEdit.headline && !copyEdit.cta) {
    throw new AdReviewError("Give a new headline or button text.");
  }

  const { data: ad, error: adError } = await db
    .from("ads")
    .select("id, campaign_id, product_id, concept, campaigns!inner(id, brand_id, status)")
    .eq("id", input.adId)
    .maybeSingle();
  if (adError) throw adError;
  if (!ad || (input.brandId && ad.campaigns.brand_id !== input.brandId)) throw new AdReviewError("That ad was not found.");
  const brandId = ad.campaigns.brand_id;

  const { data: versions, error: vError } = await db
    .from("ad_versions")
    .select("*")
    .eq("ad_id", ad.id)
    .order("version", { ascending: false });
  if (vError) throw vError;
  const latest = versions[0];
  if (!latest) throw new AdReviewError("That ad has no version yet.");
  if (latest.status === "queued" || latest.status === "generating") {
    throw new AdReviewError("This ad is still rendering. Try again when it finishes.");
  }
  // Copy edits redraw text over an existing picture: start from the newest finished one.
  const base = input.mode === "edit_copy" ? versions.find((v) => v.status === "ready" && v.background_asset_id) : latest;
  if (!base) throw new AdReviewError("This ad has no finished picture to edit yet. Regenerate it instead.");

  const [{ data: product, error: pError }, { data: brand, error: bError }] = await Promise.all([
    db.from("products").select("title, product_type").eq("id", ad.product_id).single(),
    db.from("brands").select("name, domain, current_kit_id").eq("id", brandId).single(),
  ]);
  if (pError) throw pError;
  if (bError) throw bError;

  const baseCopy = base.copy as VersionCopy;
  const baseLayout = base.layout as VersionLayout;

  let outcome: FeedbackOutcome = { rule: null, imageChange: null };
  let feedbackId: string | null = null;
  if (feedback) {
    const { data: row, error } = await db
      .from("feedback")
      .insert({
        brand_id: brandId,
        campaign_id: ad.campaign_id,
        ad_id: ad.id,
        ad_version_id: base.id,
        source: input.source,
        kind: "edit_request",
        body: feedback,
      })
      .select("id")
      .single();
    if (error) throw error;
    feedbackId = row.id;
    outcome = await learnFromFeedback(
      {
        brandId,
        campaignId: ad.campaign_id,
        adVersionId: base.id,
        feedbackId,
        feedback,
        ad: { productTitle: product.title, headline: baseCopy.headline, approach: baseLayout.approach },
      },
      { db, model: classifyModel },
    );
  }

  // Only fields actually given: zod keeps omitted optionals as undefined keys,
  // which a plain spread would turn into a missing headline or button.
  const copy = {
    ...baseCopy,
    ...(copyEdit.headline !== undefined && { headline: copyEdit.headline }),
    ...(copyEdit.cta !== undefined && { cta: copyEdit.cta }),
  };
  let snapshot: Record<string, unknown>;

  if (input.mode === "edit_copy") {
    // Same picture, new text: everything but the copy is the base version's.
    snapshot = {
      origin: "edit",
      kit_id: base.kit_id,
      variant: base.variant,
      template_id: base.template_id,
      template_version: base.template_version,
      layout: base.layout,
      model: base.model,
      prompt: base.prompt,
      input_asset_ids: base.input_asset_ids,
      memory_ids: base.memory_ids,
      background_asset_id: base.background_asset_id,
    };
  } else {
    // New picture: rebuilt from the current kit and memory, plus the requested change.
    if (!brand.current_kit_id) throw new AdReviewError("The brand has no brand kit.");
    const [{ data: kit, error: kitError }, rules] = await Promise.all([
      db.from("brand_kits").select("*").eq("id", brand.current_kit_id).single(),
      activeRules(brandId, { db }),
    ]);
    if (kitError) throw kitError;
    const concept = (ad.concept ?? {}) as { scene?: string };
    const variant = base.variant as { title?: string } | null;
    snapshot = {
      origin: "regenerate",
      kit_id: kit.id,
      variant: base.variant,
      template_id: base.template_id,
      template_version: base.template_version,
      layout: {
        approach: baseLayout.approach,
        buttonColor: pickButtonColor(kit.colors as KitColor[]),
        fontFamily: pickHeadlineFont(kit.fonts as KitFont[]),
      },
      model: base.model,
      prompt: adImagePrompt({
        approach: baseLayout.approach,
        brandName: brand.name ?? brand.domain,
        productTitle: product.title,
        variantTitle: variant?.title ?? null,
        productType: product.product_type,
        scene: concept.scene ?? "",
        brandCues: brandCues(kit),
        rules: rules.map((r) => r.rule),
        hasLifestyleReference: base.input_asset_ids.length > 1,
        revision: outcome.imageChange,
      }),
      input_asset_ids: base.input_asset_ids,
      memory_ids: rules.map((r) => r.id),
    };
  }

  const { data: version, error: versionError } = await db.rpc("create_ad_version", {
    p_ad_id: ad.id,
    p_version: {
      ...snapshot,
      parent_version_id: base.id,
      format: base.format,
      width: base.width,
      height: base.height,
      copy,
      feedback_ids: feedbackId ? [feedbackId] : [],
      status: "queued",
    } as Json,
  });
  if (versionError) throw versionError;

  // A new version is back in review; the campaign shows it rendering.
  const [{ error: adStatusError }, { error: campaignError }] = await Promise.all([
    db.from("ads").update({ status: "in_review" }).eq("id", ad.id),
    db.from("campaigns").update({ status: "generating" }).eq("id", ad.campaign_id),
  ]);
  if (adStatusError) throw adStatusError;
  if (campaignError) throw campaignError;

  startRenders([version.id]);
  return {
    adId: ad.id,
    campaignId: ad.campaign_id,
    versionId: version.id,
    version: version.version,
    mode: input.mode,
    savedRule: outcome.rule?.text ?? null,
    imageChange: outcome.imageChange,
  };
}

/** Approves a finished version (approve_ad_version); the campaign is ready once every ad is approved. */
export async function approveAdVersion(versionId: string, { db = supabaseAdmin() }: { db?: Db } = {}) {
  const { data, error } = await db.rpc("approve_ad_version", { p_version_id: versionId });
  if (error) {
    if (error.code === "PT409") throw new AdReviewError(error.message);
    throw error;
  }
  return data;
}
