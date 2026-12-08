import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { publicAssetUrl, readAsset } from "@/lib/adapters/storage";
import type { AgentState } from "@/lib/agent/prompt";
import type { ProductImage, ProductVariant } from "@/lib/catalog";
import { type AgentAd, type CampaignSummary, listCampaigns } from "@/lib/campaigns/view";
import { type LogoTone, logoTone } from "@/lib/creative/logo-tone";
import { listRules } from "@/lib/memory/rules";
import { kitValues } from "@/lib/kit/confirm";
import type { KitFieldMeta, KitValues } from "@/lib/kit/model";
import type { CatalogSummary } from "@/lib/research/kit-draft";
import type { BrandStatus } from "@/lib/research/types";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import { fetchAll } from "@/lib/supabase/fetch-all";

/**
 * Read models for pages and the agent. Plain, serializable objects: they are
 * passed from Server Components to Client Components as props.
 */

export type BrandSummary = {
  id: string;
  name: string | null;
  domain: string;
  status: BrandStatus;
  logoUrl: string | null;
  logoTone: LogoTone;
  lastOpenedAt: string;
};

export type KitView = {
  id: string;
  version: number;
  createdBy: string;
  createdAt: string;
  values: KitValues;
  fieldMeta: KitFieldMeta;
  logoUrl: string | null;
  logoTone: LogoTone;
  logoSource: string | null;
};

export type ProductCard = {
  id: string;
  title: string;
  imageUrl: string | null;
  priceCents: number | null;
  compareAtCents: number | null;
  currency: string | null;
};

export type MemoryRuleView = {
  id: string;
  rule: string;
  active: boolean;
  /** The feedback the rule was learned from; null when the user added it directly. */
  sourceFeedback: string | null;
  createdAt: string;
};

async function memoryView(db: Db, brandId: string): Promise<MemoryRuleView[]> {
  const rules = await listRules(brandId, { db });
  const feedbackIds = rules.map((r) => r.sourceFeedbackId).filter((id): id is string => !!id);
  const { data: feedback, error } = feedbackIds.length
    ? await db.from("feedback").select("id, body").in("id", feedbackIds)
    : { data: [], error: null };
  if (error) throw error;
  return rules.map((r) => ({
    id: r.id,
    rule: r.rule,
    active: r.active,
    sourceFeedback: feedback.find((f) => f.id === r.sourceFeedbackId)?.body ?? null,
    createdAt: r.createdAt,
  }));
}

export type BrandView = {
  brand: { id: string; name: string | null; domain: string; storeUrl: string; status: BrandStatus };
  kit: KitView | null;
  catalog: CatalogSummary | null;
  currency: string | null;
  products: ProductCard[];
  campaigns: CampaignSummary[];
  memory: MemoryRuleView[];
};

const PRODUCT_STRIP = 12;

/**
 * Light or dark ink for a stored logo, so it gets a backdrop it shows on.
 * Assets never change at a storage path, so the answer is cached for good.
 */
export async function storedLogoTone(storagePath: string): Promise<LogoTone> {
  "use cache";
  cacheLife("max");
  try {
    return await logoTone(await readAsset(storagePath));
  } catch {
    return "opaque";
  }
}

async function logoInfo(db: Db, assetId: string | null) {
  const none = { logoUrl: null, logoTone: "dark" as const, logoSource: null };
  if (!assetId) return none;
  const { data, error } = await db.from("assets").select("storage_path, source_url").eq("id", assetId).maybeSingle();
  if (error) throw error;
  return data
    ? { logoUrl: publicAssetUrl(data.storage_path, { db }), logoTone: await storedLogoTone(data.storage_path), logoSource: data.source_url }
    : none;
}

function toProductCard(p: {
  id: string;
  title: string;
  images: unknown;
  variants: unknown;
  price_min_cents: number | null;
  currency: string | null;
}): ProductCard {
  const images = p.images as ProductImage[];
  const variants = p.variants as ProductVariant[];
  const cheapest = [...variants].sort((a, b) => a.price_cents - b.price_cents)[0];
  return {
    id: p.id,
    title: p.title,
    imageUrl: images[0]?.src ?? null,
    priceCents: p.price_min_cents,
    compareAtCents: cheapest?.compare_at_cents ?? null,
    currency: p.currency,
  };
}

/**
 * The newest in-stock products, like the storefront's default order. Shopify
 * ids grow over time but are stored as text, so they are compared as numbers
 * on a light id-only query before the full rows are fetched.
 */
async function newestProducts(db: Db, brandId: string, limit: number) {
  const ids = await fetchAll((from, to) =>
    db
      .from("products")
      .select("id, external_id")
      .eq("brand_id", brandId)
      .is("archived_at", null)
      .eq("available", true)
      .order("id")
      .range(from, to),
  );
  const newest = ids
    .sort((a, b) => Number(b.external_id) - Number(a.external_id) || b.external_id.localeCompare(a.external_id))
    .slice(0, limit)
    .map((p) => p.id);
  if (newest.length === 0) return [];

  const { data, error: rowsError } = await db
    .from("products")
    .select("id, title, images, variants, price_min_cents, currency")
    .in("id", newest);
  if (rowsError) throw rowsError;
  return newest.map((id) => data.find((p) => p.id === id)).filter((p) => p !== undefined);
}

export async function getBrandView(brandId: string, { db = supabaseAdmin() }: { db?: Db } = {}): Promise<BrandView | null> {
  const { data: brand, error } = await db
    .from("brands")
    .select("id, name, domain, store_url, status, current_kit_id")
    .eq("id", brandId)
    .maybeSingle();
  if (error) throw error;
  if (!brand) return null;

  const [kitRow, products, campaigns, memory] = await Promise.all([
    brand.current_kit_id
      ? db
          .from("brand_kits")
          .select("*")
          .eq("id", brand.current_kit_id)
          .single()
          .then(({ data, error: e }) => {
            if (e) throw e;
            return data;
          })
      : Promise.resolve(null),
    newestProducts(db, brandId, PRODUCT_STRIP),
    listCampaigns(brandId, { db }),
    memoryView(db, brandId),
  ]);

  let kit: KitView | null = null;
  let catalog: CatalogSummary | null = null;
  let currency: string | null = products[0]?.currency ?? null;
  if (kitRow) {
    const raw = (kitRow.research_raw ?? {}) as { catalog?: CatalogSummary; shop?: { currency?: string | null } };
    catalog = raw.catalog ?? null;
    currency = raw.shop?.currency ?? currency;
    kit = {
      id: kitRow.id,
      version: kitRow.version,
      createdBy: kitRow.created_by,
      createdAt: kitRow.created_at,
      values: kitValues(kitRow),
      fieldMeta: kitRow.field_meta as KitFieldMeta,
      ...(await logoInfo(db, kitRow.logo_asset_id)),
    };
  }

  return {
    brand: {
      id: brand.id,
      name: brand.name,
      domain: brand.domain,
      storeUrl: brand.store_url,
      status: brand.status as BrandStatus,
    },
    kit,
    catalog,
    currency,
    products: products.map(toProductCard),
    campaigns,
    memory,
  };
}

export function toAgentState(view: BrandView, ads: AgentAd[] = []): AgentState {
  return {
    brand: {
      name: view.brand.name,
      domain: view.brand.domain,
      storeUrl: view.brand.storeUrl,
      status: view.brand.status,
    },
    kit: view.kit && {
      version: view.kit.version,
      createdBy: view.kit.createdBy,
      values: view.kit.values,
      fieldMeta: view.kit.fieldMeta,
      logoSource: view.kit.logoSource,
    },
    catalog: view.catalog,
    campaigns: view.campaigns.map((c) => ({ name: c.name, angle: c.angle, status: c.status })),
    today: new Date().toISOString().slice(0, 10),
    ads,
    memory: view.memory.filter((m) => m.active).map((m) => m.rule),
  };
}

/** Cache tag for the landing page's brand list: opening a brand or writing to its row expires it. */
export const BRAND_LIST_TAG = "brand-list";

/**
 * The landing page's brand list, cached so returning home renders instantly
 * (it is part of the prerender and of link prefetches). Writes in the app
 * expire the tag; the timer only catches writes from outside it, like the
 * research script.
 */
export async function cachedBrandList(): Promise<BrandPage> {
  "use cache";
  cacheTag(BRAND_LIST_TAG);
  cacheLife({ stale: 30, revalidate: 300, expire: 3600 });
  return listBrands();
}

export const BRAND_PAGE_SIZE = 8;

export type BrandPage = { brands: BrandSummary[]; hasMore: boolean };

/** Brands for the landing page, most recently opened first, one page at a time. */
export async function listBrands({
  db = supabaseAdmin(),
  offset = 0,
  limit = BRAND_PAGE_SIZE,
}: { db?: Db; offset?: number; limit?: number } = {}): Promise<BrandPage> {
  // One extra row tells whether there is another page.
  const { data: rows, error } = await db
    .from("brands")
    .select("id, name, domain, status, current_kit_id, last_opened_at")
    .order("last_opened_at", { ascending: false })
    .order("id")
    .range(offset, offset + limit);
  if (error) throw error;
  const brands = rows.slice(0, limit);

  const kitIds = brands.map((b) => b.current_kit_id).filter((id): id is string => !!id);
  const { data: kits, error: kitError } = kitIds.length
    ? await db.from("brand_kits").select("id, logo_asset_id").in("id", kitIds)
    : { data: [], error: null };
  if (kitError) throw kitError;

  const assetIds = (kits ?? []).map((k) => k.logo_asset_id).filter((id): id is string => !!id);
  const { data: assets, error: assetError } = assetIds.length
    ? await db.from("assets").select("id, storage_path").in("id", assetIds)
    : { data: [], error: null };
  if (assetError) throw assetError;

  const logoByKit = new Map(
    await Promise.all(
      (kits ?? []).map(async (k) => {
        const asset = (assets ?? []).find((a) => a.id === k.logo_asset_id);
        const logo = asset ? { url: publicAssetUrl(asset.storage_path, { db }), tone: await storedLogoTone(asset.storage_path) } : null;
        return [k.id, logo] as const;
      }),
    ),
  );

  return {
    brands: brands.map((b) => ({
      id: b.id,
      name: b.name,
      domain: b.domain,
      status: b.status as BrandStatus,
      logoUrl: (b.current_kit_id && logoByKit.get(b.current_kit_id)?.url) || null,
      logoTone: (b.current_kit_id && logoByKit.get(b.current_kit_id)?.tone) || "dark",
      lastOpenedAt: b.last_opened_at,
    })),
    hasMore: rows.length > limit,
  };
}
