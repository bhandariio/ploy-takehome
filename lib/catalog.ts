/**
 * Platform-neutral product shape. Every store adapter (Shopify today, a
 * Firecrawl product extractor or another platform later) normalizes into
 * this, so nothing downstream knows where a product came from. Field names
 * match the `products` table columns and the jsonb shapes stored in it.
 */

export type ProductSource = "shopify" | "firecrawl" | "manual";

export type ProductImage = {
  id: string | null;
  src: string;
  width: number | null;
  height: number | null;
  alt: string | null;
  position: number;
  variant_ids: string[];
};

export type ProductVariant = {
  id: string;
  title: string;
  sku: string | null;
  options: string[];
  price_cents: number;
  /** Only set when it is a real markdown (strictly above price). */
  compare_at_cents: number | null;
  available: boolean;
  image_id: string | null;
};

export type CatalogProduct = {
  source: ProductSource;
  external_id: string;
  handle: string | null;
  title: string;
  description: string | null;
  product_type: string | null;
  tags: string[];
  price_min_cents: number | null;
  price_max_cents: number | null;
  /** ISO 4217, e.g. "USD". */
  currency: string | null;
  url: string | null;
  available: boolean;
  images: ProductImage[];
  variants: ProductVariant[];
  raw: unknown;
};

/**
 * Exact decimal string -> integer cents, without float rounding.
 * "12.99" -> 1299, "25" -> 2500, "6.5" -> 650. Returns null for
 * null/empty/invalid input.
 */
export function toCents(amount: string | number | null | undefined): number | null {
  if (amount === null || amount === undefined) return null;
  const s = typeof amount === "number" ? amount.toFixed(2) : amount.trim();
  const m = /^(\d+)(?:\.(\d{0,2})\d*)?$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  ndash: "-", mdash: "-", hellip: "…", reg: "®", trade: "™", copy: "©",
};

/** Store HTML descriptions -> readable plain text (paragraphs and list items kept). */
export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|ul|ol|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text || null;
}
