import "server-only";
import { type ShopifyStore, detectShopifyStore, fetchShopifyCatalog } from "@/lib/adapters/shopify";
import { runJob } from "@/lib/jobs";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { getBrand } from "@/lib/research/brand";
import { type ResearchDeps, UnsupportedStoreError } from "@/lib/research/types";
import { fetchAll } from "@/lib/supabase/fetch-all";

export type IngestSummary = {
  fetched: number;
  created: number;
  updated: number;
  archived: number;
  skipped: number;
};

const UPSERT_CHUNK = 50; // rows carry the raw Shopify payload (~30 KB each)

/**
 * Syncs the store's catalog into `products` inside a product_sync job.
 *
 * Idempotent: rows are upserted on (brand_id, source, external_id), so a
 * re-run updates in place. Every row seen in this run gets the same
 * synced_at; Shopify products not seen are archived (never deleted: ads
 * may reference them), and a product that reappears is un-archived.
 */
export async function ingestStore(
  brandId: string,
  { store, ...deps }: ResearchDeps & { store?: ShopifyStore } = {},
): Promise<IngestSummary> {
  const db = deps.db ?? supabaseAdmin();
  const brand = await getBrand(brandId, { db });
  if (brand.platform !== "shopify") throw new UnsupportedStoreError(brand.store_url);

  return runJob(
    { brandId, kind: "product_sync", input: { store_url: brand.store_url } },
    async () => {
      const shop = store ?? (await detectShopifyStore(brand.store_url, deps));
      if (!shop) throw new UnsupportedStoreError(brand.store_url);

      const { products, skipped } = await fetchShopifyCatalog(shop, deps);
      // An empty catalog from a store that answered is far more likely a
      // storefront problem than a real empty store; never archive on it.
      if (products.length === 0) throw new Error(`${shop.origin} returned no products`);

      const existing = await fetchAll((from, to) =>
        db.from("products").select("external_id").eq("brand_id", brandId).eq("source", "shopify").order("id").range(from, to),
      );
      const known = new Set(existing.map((p) => p.external_id));

      const syncedAt = new Date().toISOString();
      const rows = products.map((p) => ({
        ...p,
        brand_id: brandId,
        images: p.images as unknown as NonNullable<Json>,
        variants: p.variants as unknown as NonNullable<Json>,
        raw: p.raw as Json,
        archived_at: null,
        synced_at: syncedAt,
      }));
      for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
        const { error } = await db
          .from("products")
          .upsert(rows.slice(i, i + UPSERT_CHUNK), { onConflict: "brand_id,source,external_id" });
        if (error) throw error;
      }

      // Runs only after every chunk succeeded, so a failed sync never archives.
      // An exact count: returned rows would stop at the API's row cap.
      const { count: archived, error: archiveError } = await db
        .from("products")
        .update({ archived_at: syncedAt }, { count: "exact" })
        .eq("brand_id", brandId)
        .eq("source", "shopify")
        .is("archived_at", null)
        .lt("synced_at", syncedAt);
      if (archiveError) throw archiveError;

      const created = products.filter((p) => !known.has(p.external_id)).length;
      const summary: IngestSummary = {
        fetched: products.length,
        created,
        updated: products.length - created,
        archived: archived ?? 0,
        skipped: skipped.length,
      };
      return { result: summary, output: { ...summary, skipped_products: skipped.slice(0, 20) } };
    },
    { db },
  );
}
