import { z } from "zod";
import { type CatalogProduct, type ProductImage, type ProductVariant, htmlToText, toCents } from "@/lib/catalog";
import { type FetchOptions, assertOk, fetchJson, fetchWithRetry } from "@/lib/http";

/**
 * Shopify storefront adapter, using the public JSON endpoints every Shopify
 * store serves without credentials:
 *   /products.json?limit=250&page=N   full catalog (prices as decimal strings, no currency)
 *   /meta.json                        shop name, description and currency
 */

export type ShopifyStore = {
  /** The store's primary domain, e.g. https://www.loopycases.com for input "loopycases.com". */
  origin: string;
  name: string | null;
  description: string | null;
  currency: string | null;
};

export type ShopifyCatalog = {
  products: CatalogProduct[];
  /** Products that failed validation, kept out instead of failing the sync. */
  skipped: { id: string | null; reason: string }[];
};

const MAX_PAGE_SIZE = 250;

const id = z.union([z.number(), z.string()]).transform(String);
const money = z.union([z.string(), z.number()]).nullish();

const shopifyVariant = z.object({
  id,
  title: z.string(),
  sku: z.string().nullish(),
  option1: z.string().nullish(),
  option2: z.string().nullish(),
  option3: z.string().nullish(),
  price: money,
  compare_at_price: money,
  available: z.boolean().optional(),
  featured_image: z.object({ id }).nullish(),
});

const shopifyImage = z.object({
  id: id.nullish(),
  src: z.string(),
  width: z.number().nullish(),
  height: z.number().nullish(),
  alt: z.string().nullish(),
  position: z.number().nullish(),
  variant_ids: z.array(id).nullish(),
});

const shopifyProduct = z.object({
  id,
  title: z.string(),
  handle: z.string(),
  body_html: z.string().nullish(),
  product_type: z.string().nullish(),
  tags: z.union([z.array(z.string()), z.string()]).nullish(),
  variants: z.array(shopifyVariant).min(1),
  images: z.array(shopifyImage).nullish(),
});

const productsPage = z.object({ products: z.array(z.unknown()) });

const shopMeta = z.object({
  /** Primary domain, e.g. "www.loopycases.com". */
  domain: z.string().nullish(),
  name: z.string().nullish(),
  description: z.string().nullish(),
  currency: z.string().nullish(),
});

/** "loopycases.com" / "https://loopycases.com/collections/x" -> "https://loopycases.com" */
export function storeOrigin(input: string): string {
  const withScheme = /^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`;
  return new URL(withScheme).origin;
}

function primaryOrigin(domain: string | null | undefined): string | null {
  if (!domain) return null;
  try {
    return storeOrigin(domain);
  } catch {
    return null;
  }
}

/** Shopify serves images protocol-relative ("//cdn.shopify.com/..."). */
function absoluteUrl(src: string): string {
  return src.startsWith("//") ? `https:${src}` : src;
}

function parseTags(tags: string[] | string | null | undefined): string[] {
  const list = Array.isArray(tags) ? tags : (tags ?? "").split(",");
  return [...new Set(list.map((t) => t.trim()).filter(Boolean))];
}

export function normalizeShopifyProduct(
  raw: unknown,
  ctx: { origin: string; currency: string | null },
): CatalogProduct {
  const p = shopifyProduct.parse(raw);

  const variants: ProductVariant[] = p.variants.map((v) => {
    const price = toCents(v.price);
    if (price === null) throw new Error(`variant ${v.id} has no valid price`);
    const compareAt = toCents(v.compare_at_price);
    return {
      id: v.id,
      title: v.title,
      sku: v.sku || null,
      options: [v.option1, v.option2, v.option3].filter((o): o is string => !!o),
      price_cents: price,
      // Stores often send "0.00" or the same price; only a higher one is a sale.
      compare_at_cents: compareAt !== null && compareAt > price ? compareAt : null,
      available: v.available ?? true,
      image_id: v.featured_image?.id ?? null,
    };
  });

  const images: ProductImage[] = (p.images ?? []).map((img, i) => ({
    id: img.id ?? null,
    src: absoluteUrl(img.src),
    width: img.width ?? null,
    height: img.height ?? null,
    alt: img.alt || null,
    position: img.position ?? i + 1,
    variant_ids: img.variant_ids ?? [],
  }));

  const prices = variants.map((v) => v.price_cents);
  return {
    source: "shopify",
    external_id: p.id,
    handle: p.handle,
    title: p.title.trim(),
    description: htmlToText(p.body_html),
    product_type: p.product_type?.trim() || null,
    tags: parseTags(p.tags),
    price_min_cents: Math.min(...prices),
    price_max_cents: Math.max(...prices),
    currency: ctx.currency,
    url: `${ctx.origin}/products/${p.handle}`,
    available: variants.some((v) => v.available),
    images: images.sort((a, b) => a.position - b.position),
    variants,
    raw,
  };
}

/**
 * Returns the store if `inputUrl` is a Shopify storefront, null if it is
 * reachable but not Shopify. Throws HttpError if the store blocks us or is
 * down, so callers can tell "not Shopify" from "could not check".
 */
export async function detectShopifyStore(inputUrl: string, opts: FetchOptions = {}): Promise<ShopifyStore | null> {
  const probeUrl = `${storeOrigin(inputUrl)}/products.json?limit=1`;
  const res = await fetchWithRetry(probeUrl, { ...opts, init: { headers: { accept: "application/json" } } });

  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  await assertOk(res, probeUrl);
  const body: unknown = (res.headers.get("content-type") ?? "").includes("json")
    ? await res.json().catch(() => null)
    : (await res.body?.cancel(), null);
  if (!productsPage.safeParse(body).success) return null;

  // Stores answer on several hostnames (loopycases.com and www.loopycases.com,
  // often without redirecting). The primary domain from meta.json is canonical,
  // so one store is one brand however the URL was typed.
  const servedOrigin = new URL(res.url || probeUrl).origin;
  let meta: z.infer<typeof shopMeta> = {};
  try {
    meta = shopMeta.parse((await fetchJson(`${servedOrigin}/meta.json`, opts)).data);
  } catch {
    // meta.json is a convenience; without it currency is unknown and the served origin is used.
  }
  return {
    origin: primaryOrigin(meta.domain) ?? servedOrigin,
    name: meta.name?.trim() || null,
    description: meta.description?.trim() || null,
    currency: meta.currency?.toUpperCase() || null,
  };
}

/** Fetches every product, page by page, until a short page. */
export async function fetchShopifyCatalog(
  store: Pick<ShopifyStore, "origin" | "currency">,
  opts: FetchOptions & { pageSize?: number; maxPages?: number } = {},
): Promise<ShopifyCatalog> {
  const { pageSize = MAX_PAGE_SIZE, maxPages = 100, ...fetchOpts } = opts;
  const products: CatalogProduct[] = [];
  const skipped: ShopifyCatalog["skipped"] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= maxPages; page++) {
    const url = `${store.origin}/products.json?limit=${pageSize}&page=${page}`;
    const { data } = await fetchJson(url, fetchOpts);
    const batch = productsPage.parse(data).products;

    for (const raw of batch) {
      try {
        const product = normalizeShopifyProduct(raw, store);
        if (seen.has(product.external_id)) continue;
        seen.add(product.external_id);
        products.push(product);
      } catch (e) {
        const rawId = (raw as { id?: unknown } | null)?.id;
        skipped.push({ id: rawId == null ? null : String(rawId), reason: e instanceof Error ? e.message : String(e) });
      }
    }
    if (batch.length < pageSize) return { products, skipped };
  }
  throw new Error(`${store.origin} has more than ${maxPages * pageSize} products; raise maxPages`);
}
