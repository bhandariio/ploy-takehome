import "server-only";
import { publicAssetUrl } from "@/lib/adapters/storage";
import type { Approach } from "@/lib/campaigns/plan";
import type { ProductImage } from "@/lib/catalog";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";

/** Serializable read models for the Ads tab (polled while ads render). */

export type CampaignStatus = "draft" | "planning" | "generating" | "review" | "ready" | "failed" | "archived";
export type VersionStatus = "queued" | "generating" | "ready" | "failed";

export type CampaignSummary = { id: string; name: string; angle: string | null; status: CampaignStatus; createdAt: string };

export type VersionOrigin = "generate" | "regenerate" | "edit" | "manual";

export type VersionView = {
  id: string;
  number: number;
  status: VersionStatus;
  origin: VersionOrigin;
  error: string | null;
  finalUrl: string | null;
  headline: string;
  cta: string;
  variantTitle: string | null;
  model: string | null;
  /** The feedback this version was made from, if any. */
  feedback: string | null;
  /** Brand memory rules the picture was generated with. */
  rules: string[];
  updatedAt: string;
};

export type AdView = {
  id: string;
  position: number;
  approach: Approach;
  hook: string | null;
  product: { id: string; title: string; imageUrl: string | null };
  approvedVersionId: string | null;
  /** The newest version, whatever its state. */
  version: VersionView | null;
  /** Every version, newest first. */
  history: VersionView[];
};

export type CampaignView = CampaignSummary & { brief: string | null; ads: AdView[] };

export async function listCampaigns(brandId: string, { db = supabaseAdmin() }: { db?: Db } = {}): Promise<CampaignSummary[]> {
  const { data, error } = await db
    .from("campaigns")
    .select("id, name, angle, status, created_at")
    .eq("brand_id", brandId)
    // Planning failures have no ads to show; their jobs keep the cost history.
    .neq("status", "failed")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data.map((c) => ({ id: c.id, name: c.name, angle: c.angle, status: c.status as CampaignStatus, createdAt: c.created_at }));
}

export async function getCampaignView(campaignId: string, { db = supabaseAdmin() }: { db?: Db } = {}): Promise<CampaignView | null> {
  const { data: campaign, error } = await db
    .from("campaigns")
    .select("id, name, angle, brief, status, created_at")
    .eq("id", campaignId)
    .maybeSingle();
  if (error) throw error;
  if (!campaign) return null;

  const { data: ads, error: adsError } = await db
    .from("ads")
    .select("id, position, concept, product_id, approved_version_id")
    .eq("campaign_id", campaignId)
    .order("position");
  if (adsError) throw adsError;

  const adIds = ads.map((a) => a.id);
  const productIds = [...new Set(ads.map((a) => a.product_id))];
  const [{ data: versions, error: vError }, { data: products, error: pError }] = await Promise.all([
    adIds.length
      ? db
          .from("ad_versions")
          .select("id, ad_id, version, status, origin, error, final_asset_id, copy, variant, model, feedback_ids, memory_ids, updated_at")
          .in("ad_id", adIds)
          .order("version", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    productIds.length
      ? db.from("products").select("id, title, images").in("id", productIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (vError) throw vError;
  if (pError) throw pError;

  const finalIds = versions.map((v) => v.final_asset_id).filter((id): id is string => !!id);
  const feedbackIds = [...new Set(versions.flatMap((v) => v.feedback_ids))];
  const memoryIds = [...new Set(versions.flatMap((v) => v.memory_ids))];
  const [finals, feedback, rules] = await Promise.all([
    finalIds.length ? db.from("assets").select("id, storage_path").in("id", finalIds) : Promise.resolve({ data: [], error: null }),
    feedbackIds.length ? db.from("feedback").select("id, body").in("id", feedbackIds) : Promise.resolve({ data: [], error: null }),
    // Rules may have been edited or deleted since; a deleted rule simply drops out.
    memoryIds.length ? db.from("brand_memory").select("id, rule").in("id", memoryIds) : Promise.resolve({ data: [], error: null }),
  ]);
  for (const r of [finals, feedback, rules]) if (r.error) throw r.error;

  const toVersion = (v: (typeof versions)[number]): VersionView => {
    const finalAsset = v.final_asset_id ? finals.data!.find((f) => f.id === v.final_asset_id) : undefined;
    const copy = (v.copy ?? {}) as { headline?: string; cta?: string };
    const variant = (v.variant ?? null) as { title?: string } | null;
    return {
      id: v.id,
      number: v.version,
      status: v.status as VersionStatus,
      origin: v.origin as VersionOrigin,
      error: v.error,
      finalUrl: finalAsset ? publicAssetUrl(finalAsset.storage_path, { db }) : null,
      headline: copy.headline ?? "",
      cta: copy.cta ?? "",
      variantTitle: variant?.title ?? null,
      model: v.model,
      feedback: feedback.data!.find((f) => f.id === v.feedback_ids[0])?.body ?? null,
      rules: v.memory_ids.map((id) => rules.data!.find((r) => r.id === id)?.rule).filter((r): r is string => !!r),
      updatedAt: v.updated_at,
    };
  };

  return {
    id: campaign.id,
    name: campaign.name,
    angle: campaign.angle,
    brief: campaign.brief,
    status: campaign.status as CampaignStatus,
    createdAt: campaign.created_at,
    ads: ads.map((a) => {
      const concept = (a.concept ?? {}) as { hook?: string; approach?: Approach };
      const product = products.find((p) => p.id === a.product_id);
      const history = versions.filter((v) => v.ad_id === a.id).map(toVersion); // ordered newest first
      return {
        id: a.id,
        position: a.position,
        approach: concept.approach ?? "scene",
        hook: concept.hook ?? null,
        product: {
          id: a.product_id,
          title: product?.title ?? "Product",
          imageUrl: (product?.images as ProductImage[] | undefined)?.[0]?.src ?? null,
        },
        approvedVersionId: a.approved_version_id,
        version: history[0] ?? null,
        history,
      };
    }),
  };
}

/** An ad as the chat agent sees it, so it can act on "the second ad". */
export type AgentAd = {
  id: string;
  campaign: string;
  position: number;
  productTitle: string;
  approach: Approach;
  headline: string;
  status: VersionStatus | null;
  approved: boolean;
};

/** Ads of the brand's most recent campaigns, newest campaign first. */
export async function listRecentAds(
  brandId: string,
  { db = supabaseAdmin(), campaigns = 3 }: { db?: Db; campaigns?: number } = {},
): Promise<AgentAd[]> {
  const recent = (await listCampaigns(brandId, { db })).slice(0, campaigns);
  if (recent.length === 0) return [];
  const { data: ads, error } = await db
    .from("ads")
    .select("id, campaign_id, position, concept, approved_version_id, products(title), ad_versions!ad_versions_ad_id_fkey(id, version, status, copy)")
    .in(
      "campaign_id",
      recent.map((c) => c.id),
    );
  if (error) throw error;
  return recent.flatMap((c) =>
    ads
      .filter((a) => a.campaign_id === c.id)
      .sort((a, b) => a.position - b.position)
      .map((a) => {
        const latest = [...a.ad_versions].sort((x, y) => y.version - x.version)[0];
        return {
          id: a.id,
          campaign: c.name,
          position: a.position + 1,
          productTitle: a.products?.title ?? "Product",
          approach: ((a.concept ?? {}) as { approach?: Approach }).approach ?? "scene",
          headline: ((latest?.copy ?? {}) as { headline?: string }).headline ?? "",
          status: (latest?.status as VersionStatus | undefined) ?? null,
          approved: !!latest && a.approved_version_id === latest.id,
        };
      }),
  );
}
