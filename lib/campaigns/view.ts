import "server-only";
import { publicAssetUrl } from "@/lib/adapters/storage";
import type { Approach } from "@/lib/campaigns/plan";
import type { ProductImage } from "@/lib/catalog";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";

/** Serializable read models for the Ads tab (polled while ads render). */

export type CampaignStatus = "draft" | "planning" | "generating" | "review" | "ready" | "failed" | "archived";
export type VersionStatus = "queued" | "generating" | "ready" | "failed";

export type CampaignSummary = { id: string; name: string; angle: string | null; status: CampaignStatus; createdAt: string };

export type AdView = {
  id: string;
  position: number;
  approach: Approach;
  hook: string | null;
  product: { id: string; title: string; imageUrl: string | null };
  version: {
    id: string;
    number: number;
    status: VersionStatus;
    error: string | null;
    finalUrl: string | null;
    headline: string;
    cta: string;
    variantTitle: string | null;
    model: string | null;
    updatedAt: string;
  } | null;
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
    .select("id, position, concept, product_id")
    .eq("campaign_id", campaignId)
    .order("position");
  if (adsError) throw adsError;

  const adIds = ads.map((a) => a.id);
  const productIds = [...new Set(ads.map((a) => a.product_id))];
  const [{ data: versions, error: vError }, { data: products, error: pError }] = await Promise.all([
    adIds.length
      ? db
          .from("ad_versions")
          .select("id, ad_id, version, status, error, final_asset_id, copy, variant, model, updated_at")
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
  const { data: finals, error: fError } = finalIds.length
    ? await db.from("assets").select("id, storage_path").in("id", finalIds)
    : { data: [], error: null };
  if (fError) throw fError;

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
      const latest = versions.find((v) => v.ad_id === a.id); // ordered newest first
      const finalAsset = latest?.final_asset_id ? finals.find((f) => f.id === latest.final_asset_id) : undefined;
      const copy = (latest?.copy ?? {}) as { headline?: string; cta?: string };
      const variant = (latest?.variant ?? null) as { title?: string } | null;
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
        version: latest
          ? {
              id: latest.id,
              number: latest.version,
              status: latest.status as VersionStatus,
              error: latest.error,
              finalUrl: finalAsset ? publicAssetUrl(finalAsset.storage_path, { db }) : null,
              headline: copy.headline ?? "",
              cta: copy.cta ?? "",
              variantTitle: variant?.title ?? null,
              model: latest.model,
              updatedAt: latest.updated_at,
            }
          : null,
      };
    }),
  };
}
