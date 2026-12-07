import "server-only";
import type { Document } from "firecrawl";
import { z } from "zod";
import { firecrawl } from "@/lib/firecrawl";

/**
 * Site branding from one Firecrawl scrape of the homepage (`branding` +
 * `markdown` formats, 1 credit). Works for any website, Shopify or not.
 */

export type BrandColor = { role: string; hex: string };
export type BrandFont = { family: string; role: string | null };

export type SiteBrand = {
  /** Final page URL after redirects. */
  url: string;
  name: string | null;
  title: string | null;
  description: string | null;
  logo_url: string | null;
  favicon_url: string | null;
  og_image_url: string | null;
  color_scheme: "light" | "dark" | null;
  colors: BrandColor[];
  fonts: BrandFont[];
  personality: { tone: string | null; energy: string | null; target_audience: string | null } | null;
  /** Firecrawl's own 0-1 confidence in the extracted branding. */
  confidence: number | null;
  homepage_markdown: string;
};

/** Homepages carry long nav/footer lists; past this the text adds noise, not signal. */
const MAX_MARKDOWN_CHARS = 40_000;

const str = z.string().trim().min(1).nullish().catch(null);

const brandingSchema = z
  .object({
    brandName: str,
    logo: str,
    colorScheme: z.enum(["light", "dark"]).nullish().catch(null),
    colors: z.record(z.string(), z.unknown()).nullish().catch(null),
    fonts: z
      .array(z.object({ family: z.string(), role: z.string().nullish() }).loose())
      .nullish()
      .catch(null),
    typography: z
      .object({ fontFamilies: z.record(z.string(), z.unknown()).nullish() })
      .loose()
      .nullish()
      .catch(null),
    images: z.object({ logo: str, favicon: str, ogImage: str }).loose().nullish().catch(null),
    personality: z
      .object({ tone: str, energy: str, targetAudience: str })
      .loose()
      .nullish()
      .catch(null),
    confidence: z.object({ overall: z.number().nullish() }).loose().nullish().catch(null),
  })
  .loose();

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function resolveUrl(value: string | null | undefined, base: string): string | null {
  if (!value) return null;
  try {
    return new URL(value, base).toString();
  } catch {
    return null;
  }
}

function cleanFamily(family: string): string {
  return family.split(",")[0].replace(/["']/g, "").trim();
}

/** Pure: Firecrawl Document -> SiteBrand. */
export function toSiteBrand(doc: Document, requestedUrl: string): SiteBrand {
  const meta = (doc.metadata ?? {}) as Record<string, unknown>;
  const metaStr = (key: string) => (typeof meta[key] === "string" && meta[key] ? (meta[key] as string) : null);
  const url = metaStr("url") ?? metaStr("sourceURL") ?? requestedUrl;
  const b = brandingSchema.parse(doc.branding ?? {});

  const colors: BrandColor[] = Object.entries(b.colors ?? {})
    .filter((e): e is [string, string] => typeof e[1] === "string" && HEX.test(e[1].trim()))
    .map(([role, hex]) => ({ role, hex: hex.trim().toUpperCase() }));

  const fonts: BrandFont[] = [];
  const addFont = (family: string, role: string | null) => {
    const f = cleanFamily(family);
    if (f && !fonts.some((x) => x.family === f && x.role === role)) fonts.push({ family: f, role });
  };
  for (const f of b.fonts ?? []) addFont(f.family, f.role ?? null);
  if (fonts.length === 0) {
    for (const [role, family] of Object.entries(b.typography?.fontFamilies ?? {})) {
      if (typeof family === "string") addFont(family, role);
    }
  }

  const p = b.personality;
  return {
    url,
    name: b.brandName ?? null,
    title: metaStr("ogTitle") ?? metaStr("title"),
    description: metaStr("description") ?? metaStr("ogDescription"),
    logo_url: resolveUrl(b.logo ?? b.images?.logo, url),
    favicon_url: resolveUrl(b.images?.favicon ?? metaStr("favicon"), url),
    og_image_url: resolveUrl(b.images?.ogImage ?? metaStr("ogImage"), url),
    color_scheme: b.colorScheme ?? null,
    colors,
    fonts,
    personality: p
      ? { tone: p.tone ?? null, energy: p.energy ?? null, target_audience: p.targetAudience ?? null }
      : null,
    confidence: b.confidence?.overall ?? null,
    homepage_markdown: (doc.markdown ?? "").slice(0, MAX_MARKDOWN_CHARS),
  };
}

export type ScrapeClient = { scrape(url: string, options: object): Promise<Document> };

export async function scrapeSiteBrand(
  url: string,
  { client = firecrawl() }: { client?: ScrapeClient } = {},
): Promise<{ brand: SiteBrand; creditsUsed: number | null; raw: Document }> {
  const doc = await client.scrape(url, {
    formats: ["branding", "markdown"],
    // Nav and footer carry brand voice and taglines; keep the whole page.
    onlyMainContent: false,
    timeout: 60_000,
  });
  const credits = (doc.metadata as { creditsUsed?: unknown } | undefined)?.creditsUsed;
  return {
    brand: toSiteBrand(doc, url),
    creditsUsed: typeof credits === "number" ? credits : null,
    raw: doc,
  };
}
