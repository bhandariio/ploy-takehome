import { errorMessage } from "@/lib/errors";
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
  /**
   * The public storefront: the brand's identity, what gets scraped, and where
   * product links point. The store's primary domain, e.g.
   * https://www.loopycases.com for input "loopycases.com".
   */
  origin: string;
  /**
   * Where the storefront JSON (/products.json, /meta.json) is served. Same as
   * origin for a regular Shopify theme; for a headless store (custom frontend
   * such as hiutdenim.co.uk) it is the store's *.myshopify.com domain.
   */
  apiOrigin: string;
  headless: boolean;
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
 * Probes `origin` for Shopify's storefront JSON. Returns the origin that
 * served it (after redirects), null if it is not there, and throws HttpError
 * if the site blocks us or is down.
 */
async function probeCatalog(origin: string, opts: FetchOptions): Promise<string | null> {
  const probeUrl = `${origin}/products.json?limit=1`;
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
  return new URL(res.url || probeUrl).origin;
}

async function readMeta(origin: string, opts: FetchOptions): Promise<z.infer<typeof shopMeta>> {
  try {
    return shopMeta.parse((await fetchJson(`${origin}/meta.json`, opts)).data);
  } catch {
    return {}; // meta.json is a convenience: without it, name and currency are unknown
  }
}

const MAX_HOMEPAGE_BYTES = 3 * 1024 * 1024;

/**
 * The *.myshopify.com store a page references most often (in image URLs,
 * checkout links and storefront config), or null.
 */
export function myshopifyDomainIn(html: string): string | null {
  const counts = new Map<string, number>();
  for (const m of html.matchAll(/\b([a-z0-9][a-z0-9-]{0,60})\.myshopify\.com\b/gi)) {
    const domain = `${m[1].toLowerCase()}.myshopify.com`;
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** A headless storefront's homepage: its final origin and the Shopify store behind it. */
async function findHeadlessStore(origin: string, opts: FetchOptions): Promise<{ publicOrigin: string; apiOrigin: string } | null> {
  const res = await fetchWithRetry(`${origin}/`, { ...opts, init: { headers: { accept: "text/html" } } });
  // Blocked or down: say so. Any other failure just means "not a headless Shopify store".
  if (res.status === 403 || res.status === 429 || res.status >= 500) await assertOk(res, `${origin}/`);
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) {
    await res.body?.cancel();
    return null;
  }
  const html = (await res.text()).slice(0, MAX_HOMEPAGE_BYTES);
  const domain = myshopifyDomainIn(html);
  if (!domain) return null;
  const apiOrigin = await probeCatalog(`https://${domain}`, opts).catch(() => null);
  if (!apiOrigin) return null;
  return { publicOrigin: new URL(res.url || origin).origin, apiOrigin };
}

/**
 * Returns the store if `inputUrl` is a Shopify store, null if it is
 * reachable but not Shopify. Throws HttpError if the store blocks us or is
 * down, so callers can tell "not Shopify" from "could not check".
 *
 * Regular stores serve /products.json on their own domain. Headless stores
 * (a custom frontend in front of Shopify) do not; their homepage still names
 * the *.myshopify.com store, which serves the same JSON.
 */
export async function detectShopifyStore(inputUrl: string, opts: FetchOptions = {}): Promise<ShopifyStore | null> {
  const inputOrigin = storeOrigin(inputUrl);

  const servedOrigin = await probeCatalog(inputOrigin, opts);
  if (servedOrigin) {
    // Stores answer on several hostnames (loopycases.com and www.loopycases.com,
    // often without redirecting). The primary domain from meta.json is canonical,
    // so one store is one brand however the URL was typed.
    const meta = await readMeta(servedOrigin, opts);
    const origin = primaryOrigin(meta.domain) ?? servedOrigin;
    return { origin, apiOrigin: origin, headless: false, ...shopDetails(meta) };
  }

  const headless = await findHeadlessStore(inputOrigin, opts);
  if (!headless) return null;
  // meta.json's domain is the myshopify one here; the brand is the public site.
  const meta = await readMeta(headless.apiOrigin, opts);
  return { origin: headless.publicOrigin, apiOrigin: headless.apiOrigin, headless: true, ...shopDetails(meta) };
}

function shopDetails(meta: z.infer<typeof shopMeta>) {
  return {
    name: meta.name?.trim() || null,
    description: meta.description?.trim() || null,
    currency: meta.currency?.toUpperCase() || null,
  };
}

/** Fetches every product, page by page, until a short page. */
export async function fetchShopifyCatalog(
  store: Pick<ShopifyStore, "origin" | "currency"> & { apiOrigin?: string },
  opts: FetchOptions & { pageSize?: number; maxPages?: number } = {},
): Promise<ShopifyCatalog> {
  const { pageSize = MAX_PAGE_SIZE, maxPages = 100, ...fetchOpts } = opts;
  const products: CatalogProduct[] = [];
  const skipped: ShopifyCatalog["skipped"] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= maxPages; page++) {
    // JSON from the API origin; product links (normalize) point at the public site.
    const url = `${store.apiOrigin ?? store.origin}/products.json?limit=${pageSize}&page=${page}`;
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
        skipped.push({ id: rawId == null ? null : String(rawId), reason: errorMessage(e) });
      }
    }
    if (batch.length < pageSize) return { products, skipped };
  }
  throw new Error(`${store.origin} has more than ${maxPages * pageSize} products; raise maxPages`);
}
