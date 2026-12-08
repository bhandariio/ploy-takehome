import "server-only";
import { type ShopifyStore, detectShopifyStore, storeOrigin } from "@/lib/adapters/shopify";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { DEMO_WORKSPACE_ID } from "@/lib/workspace";
import { type Brand, type BrandStatus, type ResearchDeps, UnsupportedStoreError } from "@/lib/research/types";

/**
 * Detects the Shopify store behind `url` and saves the brand under the
 * store's primary domain, so "loopycases.com" and "https://www.loopycases.com/x"
 * are the same brand. Re-running on a known store reuses its row (keeping its
 * kit history) and restarts it at `ingesting`.
 */
export async function createBrand(
  url: string,
  {
    db = supabaseAdmin(),
    workspaceId = DEMO_WORKSPACE_ID,
    store: detected,
    ...deps
  }: ResearchDeps & { workspaceId?: string; store?: ShopifyStore } = {},
): Promise<{ brand: Brand; store: ShopifyStore }> {
  const store = detected ?? (await detectShopifyStore(url, deps));
  if (!store) throw new UnsupportedStoreError(url);

  const { data: brand, error } = await db
    .from("brands")
    .upsert(
      {
        workspace_id: workspaceId,
        store_url: store.origin,
        domain: brandDomain(store),
        name: store.name,
        platform: "shopify",
        status: "ingesting",
      },
      { onConflict: "workspace_id,domain" },
    )
    .select()
    .single();
  if (error) throw error;
  return { brand, store };
}

/** The key a store is saved under: its primary hostname, e.g. "www.loopycases.com". */
export function brandDomain(store: Pick<ShopifyStore, "origin">): string {
  return new URL(store.origin).hostname.toLowerCase();
}

/** The brand already saved for this store, if any. */
export async function findBrandByStore(
  store: Pick<ShopifyStore, "origin">,
  { db = supabaseAdmin(), workspaceId = DEMO_WORKSPACE_ID }: ResearchDeps & { workspaceId?: string } = {},
): Promise<Brand | null> {
  const { data, error } = await db
    .from("brands")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("domain", brandDomain(store))
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * The brand saved for a typed store URL, without contacting the store: its
 * hostname with or without "www.". Lets a known store open even while the
 * store is slow or rate-limiting us. Null when unknown (detect it instead).
 */
export async function findBrandByUrl(
  url: string,
  { db = supabaseAdmin(), workspaceId = DEMO_WORKSPACE_ID }: ResearchDeps & { workspaceId?: string } = {},
): Promise<Brand | null> {
  const bare = new URL(storeOrigin(url)).hostname.toLowerCase().replace(/^www\./, "");
  const { data, error } = await db
    .from("brands")
    .select("*")
    .eq("workspace_id", workspaceId)
    .in("domain", [bare, `www.${bare}`])
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Moves the brand to the top of the landing page's recent brands. */
export async function recordBrandOpened(brandId: string, { db = supabaseAdmin() }: ResearchDeps = {}): Promise<void> {
  const { error } = await db.from("brands").update({ last_opened_at: new Date().toISOString() }).eq("id", brandId);
  if (error) throw error;
}

export async function setBrandStatus(
  brandId: string,
  status: BrandStatus,
  { db = supabaseAdmin() }: ResearchDeps = {},
): Promise<void> {
  const { error } = await db.from("brands").update({ status }).eq("id", brandId);
  if (error) throw error;
}

export async function getBrand(brandId: string, { db = supabaseAdmin() }: ResearchDeps = {}): Promise<Brand> {
  const { data, error } = await db.from("brands").select("*").eq("id", brandId).single();
  if (error) throw error;
  return data;
}
