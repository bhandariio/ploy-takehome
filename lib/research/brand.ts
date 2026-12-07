import "server-only";
import { type ShopifyStore, detectShopifyStore } from "@/lib/adapters/shopify";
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
  { db = supabaseAdmin(), workspaceId = DEMO_WORKSPACE_ID, ...deps }: ResearchDeps & { workspaceId?: string } = {},
): Promise<{ brand: Brand; store: ShopifyStore }> {
  const store = await detectShopifyStore(url, deps);
  if (!store) throw new UnsupportedStoreError(url);

  const { data: brand, error } = await db
    .from("brands")
    .upsert(
      {
        workspace_id: workspaceId,
        store_url: store.origin,
        domain: new URL(store.origin).hostname.toLowerCase(),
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
