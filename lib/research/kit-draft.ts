import { z } from "zod";
import type { SiteBrand } from "@/lib/adapters/firecrawl";

/**
 * Pure pieces of brand-kit research: the model's output schema, the prompt,
 * and the post-checks that decide what counts as "scraped".
 */

export type FieldSource = "scraped" | "inferred";
export type FieldMeta = { source: FieldSource; evidence: string | null; confidence: number | null };
export type KitFieldMeta = Partial<Record<"logo" | "colors" | "fonts" | KitTextField, FieldMeta>>;
export type KitTextField = "voice" | "value_prop" | "audience" | "tone_tags";

const provenance = {
  source: z
    .enum(["scraped", "inferred"])
    .describe('"scraped" only if the site states it; "inferred" if you concluded it.'),
  evidence: z
    .string()
    .describe(
      "If scraped: an exact quote copied character-for-character from the site material. " +
        "If inferred: one sentence on what you based it on.",
    ),
};

export const kitDraftSchema = z.object({
  voice: z.object({
    value: z.string().describe("How the brand talks, 1-2 sentences, specific enough to write copy from."),
    ...provenance,
  }),
  value_prop: z.object({
    value: z.string().describe("Why customers buy from this brand, one sentence."),
    ...provenance,
  }),
  audience: z.object({
    value: z.string().describe("Who buys, one sentence: demographics, situation and motivation."),
    ...provenance,
  }),
  tone_tags: z.object({
    value: z.array(z.string()).describe("3 to 6 lowercase adjectives for the tone, e.g. playful, bold."),
    ...provenance,
  }),
});

export type KitDraft = z.infer<typeof kitDraftSchema>;

/** Minimal product fields the summary needs (a subset of the products row). */
export type ProductSummaryInput = {
  title: string;
  product_type: string | null;
  tags: string[];
  price_min_cents: number | null;
  available: boolean;
  variants: unknown;
};

export type CatalogSummary = {
  product_count: number;
  available_count: number;
  on_sale_count: number;
  product_types: { type: string; count: number }[];
  price_cents: { min: number; median: number; max: number } | null;
  top_tags: string[];
  sample_titles: string[];
};

function countBy<T>(items: T[], key: (t: T) => string | null): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

function hasSale(variants: unknown): boolean {
  return Array.isArray(variants) && variants.some((v) => typeof v?.compare_at_cents === "number");
}

/** Compact catalog overview for the research prompt (not the whole catalog). */
export function summarizeCatalog(products: ProductSummaryInput[]): CatalogSummary {
  // Free items (add-ons, samples, placeholders like Hiut's £0 product) are not what the brand charges.
  const prices = products
    .map((p) => p.price_min_cents)
    .filter((n): n is number => n !== null && n > 0)
    .sort((a, b) => a - b);
  const available = products.filter((p) => p.available);
  return {
    product_count: products.length,
    available_count: available.length,
    on_sale_count: products.filter((p) => hasSale(p.variants)).length,
    product_types: countBy(products, (p) => p.product_type).slice(0, 12).map(({ value, count }) => ({ type: value, count })),
    price_cents: prices.length
      ? { min: prices[0], median: prices[Math.floor(prices.length / 2)], max: prices[prices.length - 1] }
      : null,
    top_tags: countBy(products.flatMap((p) => p.tags), (t) => t.toLowerCase()).slice(0, 20).map((t) => t.value),
    sample_titles: [...available, ...products.filter((p) => !p.available)].slice(0, 40).map((p) => p.title),
  };
}

export type ResearchMaterial = {
  shop: { name: string | null; description: string | null; currency: string | null };
  site: SiteBrand;
  catalog: CatalogSummary;
};

/** Everything the model sees that could be quoted. Evidence for "scraped" must come from here. */
export function quotableText(m: ResearchMaterial): string {
  return [m.shop.name, m.shop.description, m.site.title, m.site.description, m.site.homepage_markdown, ...m.catalog.sample_titles]
    .filter(Boolean)
    .join("\n");
}

export const RESEARCH_SYSTEM = `You are a brand strategist preparing a brand kit that an ad copywriter and an image model will use to make ads for an online store.
Work only from the material provided. Be specific to this brand: avoid generic phrases that would fit any store.
For every field, label where it came from:
- "scraped": the site says it. evidence must be an exact quote copied from the material (no paraphrase, no ellipsis).
- "inferred": you concluded it from the material. evidence is one sentence naming what you based it on.`;

export function buildResearchPrompt(m: ResearchMaterial): string {
  const { shop, site, catalog } = m;
  const money = (c: number) => `${(c / 100).toFixed(2)} ${shop.currency ?? ""}`.trim();
  return [
    `# Store`,
    `Name: ${shop.name ?? site.name ?? "unknown"}`,
    shop.description && `Store description: ${shop.description}`,
    site.title && `Homepage title: ${site.title}`,
    site.description && `Meta description: ${site.description}`,
    site.personality &&
      `Automated style read of the site (a hint, not a source to quote): tone ${site.personality.tone ?? "?"}, energy ${site.personality.energy ?? "?"}, audience ${site.personality.target_audience ?? "?"}`,
    ``,
    `# Catalog (${catalog.product_count} products, ${catalog.available_count} in stock, ${catalog.on_sale_count} on sale)`,
    `Types: ${catalog.product_types.map((t) => `${t.type} (${t.count})`).join(", ")}`,
    catalog.price_cents &&
      `Prices: ${money(catalog.price_cents.min)} to ${money(catalog.price_cents.max)}, median ${money(catalog.price_cents.median)}`,
    `Common tags: ${catalog.top_tags.join(", ")}`,
    `Products:`,
    ...catalog.sample_titles.map((t) => `- ${t}`),
    ``,
    `# Homepage text`,
    site.homepage_markdown,
    ``,
    `Write the brand kit: voice, value_prop, audience and tone_tags.`,
  ]
    // Drops absent optional lines (null/undefined/false); keeps "" section breaks.
    .filter((line): line is string => typeof line === "string")
    .join("\n");
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[*_`#>[\]()]/g, " ") // markdown syntax around quoted words
    .replace(/\s+/g, " ")
    .trim();
}

const MIN_QUOTE_CHARS = 12;

/**
 * Keeps "scraped" only when the evidence really is a quote from the site
 * material; otherwise downgrades to "inferred". Models sometimes label a
 * paraphrase as scraped.
 */
export function verifyProvenance(
  field: { source: FieldSource; evidence: string },
  corpus: string,
): FieldMeta {
  const evidence = field.evidence.trim().replace(/^["'“‘]+|["'”’]+$/g, "");
  if (field.source === "scraped") {
    const quote = normalize(evidence);
    if (quote.length >= MIN_QUOTE_CHARS && normalize(corpus).includes(quote)) {
      return { source: "scraped", evidence, confidence: null };
    }
    return { source: "inferred", evidence: `${evidence} (not found verbatim on the site)`, confidence: null };
  }
  return { source: "inferred", evidence: evidence || null, confidence: null };
}

export function cleanToneTags(tags: string[]): string[] {
  return [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 6);
}

/**
 * Shopify CDN URLs carry resize parameters (Firecrawl reports the logo as it
 * is displayed, e.g. ?height=160). Without them the CDN serves the original.
 */
export function fullSizeImageUrl(url: string): string {
  try {
    const u = new URL(url);
    const shopifyCdn = u.hostname === "cdn.shopify.com" || u.pathname.startsWith("/cdn/shop/");
    if (!shopifyCdn) return url;
    for (const p of ["width", "height", "crop"]) u.searchParams.delete(p);
    return u.toString();
  } catch {
    return url;
  }
}
