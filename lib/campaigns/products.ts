import "server-only";
import type { ProductImage, ProductVariant } from "@/lib/catalog";
import { lifestylePhotos } from "@/lib/creative/references";
import { formatPrice } from "@/lib/images";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import { fetchAll } from "@/lib/supabase/fetch-all";

/** Compact product listing for the agent (listProducts) and product cards for the UI. */

export type ProductListing = {
  id: string;
  title: string;
  type: string | null;
  price: string | null;
  wasPrice: string | null;
  onSale: boolean;
  /** Has a lifestyle photo of its own, so it can carry a real-photo ad. */
  hasRealPhoto: boolean;
};

type Row = {
  id: string;
  title: string;
  product_type: string | null;
  price_min_cents: number | null;
  currency: string | null;
  images: unknown;
  variants: unknown;
};

export function toListing(row: Row): ProductListing {
  const variants = row.variants as ProductVariant[];
  const images = row.images as ProductImage[];
  const cheapest = [...variants].filter((v) => v.available).sort((a, b) => a.price_cents - b.price_cents)[0];
  const sale = variants.find((v) => v.available && v.compare_at_cents !== null);
  return {
    id: row.id,
    title: row.title,
    type: row.product_type,
    price: formatPrice(cheapest?.price_cents ?? row.price_min_cents, row.currency),
    wasPrice: sale ? formatPrice(sale.compare_at_cents, row.currency) : null,
    onSale: !!sale,
    hasRealPhoto: lifestylePhotos({ images, variants }).length > 0,
  };
}

export async function searchProducts(
  brandId: string,
  filters: { query?: string; productType?: string; onSale?: boolean; limit?: number },
  { db = supabaseAdmin() }: { db?: Db } = {},
): Promise<{ total: number; products: ProductListing[] }> {
  const data = await fetchAll((from, to) => {
    let q = db
      .from("products")
      .select("id, title, product_type, price_min_cents, currency, images, variants")
      .eq("brand_id", brandId)
      .is("archived_at", null)
      .eq("available", true);
    if (filters.query) q = q.ilike("title", `%${filters.query.replace(/[%_]/g, "")}%`);
    if (filters.productType) q = q.ilike("product_type", filters.productType.replace(/[%_]/g, ""));
    return q.order("title").order("id").range(from, to);
  });

  const listed = data.map(toListing).filter((p) => (filters.onSale === undefined ? true : p.onSale === filters.onSale));
  return { total: listed.length, products: listed.slice(0, Math.min(filters.limit ?? 20, 40)) };
}

export type ProductCardView = { id: string; title: string; imageUrl: string | null; price: string | null; wasPrice: string | null };

/** Cards for the angle picker, in the order asked for. */
export async function productCards(brandId: string, ids: string[], { db = supabaseAdmin() }: { db?: Db } = {}) {
  if (ids.length === 0) return [];
  const { data, error } = await db
    .from("products")
    .select("id, title, product_type, price_min_cents, currency, images, variants")
    .eq("brand_id", brandId)
    .in("id", ids);
  if (error) throw error;
  return ids
    .map((id) => data.find((p) => p.id === id))
    .filter((p) => p !== undefined)
    .map((p): ProductCardView => {
      const listing = toListing(p);
      return {
        id: p.id,
        title: p.title,
        imageUrl: (p.images as ProductImage[])[0]?.src ?? null,
        price: listing.price,
        wasPrice: listing.wasPrice,
      };
    });
}
