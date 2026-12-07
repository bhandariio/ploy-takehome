import "server-only";
import { Output, generateText } from "ai";
import { type SiteBrand, scrapeSiteBrand } from "@/lib/adapters/firecrawl";
import { type ShopifyStore, detectShopifyStore } from "@/lib/adapters/shopify";
import { type Asset, storeDataUrlImage, storeRemoteImage } from "@/lib/adapters/storage";
import { gatewayCostUsd, gatewayGenerationId } from "@/lib/ai/cost";
import { models } from "@/lib/ai/models";
import { runJob } from "@/lib/jobs";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { getBrand } from "@/lib/research/brand";
import {
  type KitFieldMeta,
  type ResearchMaterial,
  RESEARCH_SYSTEM,
  buildResearchPrompt,
  cleanToneTags,
  fullSizeImageUrl,
  kitDraftSchema,
  quotableText,
  summarizeCatalog,
  verifyProvenance,
} from "@/lib/research/kit-draft";
import type { Brand, BrandKit, ResearchDeps } from "@/lib/research/types";

/** Firecrawl homepage scrape, recorded as a crawl job. */
export async function scrapeBrandSite(brand: Pick<Brand, "id" | "store_url">, deps: ResearchDeps = {}): Promise<SiteBrand> {
  return runJob(
    { brandId: brand.id, kind: "crawl", model: "firecrawl/scrape:branding+markdown", input: { url: brand.store_url } },
    async () => {
      const { brand: site, creditsUsed, raw } = await scrapeSiteBrand(brand.store_url, { client: deps.firecrawl });
      const { homepage_markdown, ...summary } = site;
      return {
        result: site,
        // Firecrawl bills in credits, not USD: kept in output, cost_usd stays null.
        output: {
          credits_used: creditsUsed,
          scrape_id: (raw.metadata as { scrapeId?: string } | undefined)?.scrapeId ?? null,
          markdown_chars: homepage_markdown.length,
          ...summary,
        } as Json,
      };
    },
    { db: deps.db },
  );
}

/** Error text for warnings: Supabase errors are plain objects, not Error instances. */
function describeError(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

async function storeLogo(brandId: string, logoUrl: string, deps: ResearchDeps): Promise<Asset> {
  // Inline SVG logos arrive as data: URLs; store their bytes directly.
  if (logoUrl.startsWith("data:")) return storeDataUrlImage({ brandId, kind: "logo", dataUrl: logoUrl }, { db: deps.db });
  const opts = { db: deps.db, fetch: deps.fetch, sleep: deps.sleep };
  const full = fullSizeImageUrl(logoUrl);
  try {
    return await storeRemoteImage({ brandId, kind: "logo", sourceUrl: full }, opts);
  } catch (e) {
    if (full === logoUrl) throw e;
    return storeRemoteImage({ brandId, kind: "logo", sourceUrl: logoUrl }, opts);
  }
}

/**
 * Builds and saves the brand's next kit version from the scrape and the
 * synced catalog: one research-model call (brand_research job) for voice,
 * value prop, audience and tone; colors, fonts and logo straight from the
 * scrape. Every field is labeled scraped or inferred in field_meta.
 */
export async function extractBrandKit(
  brandId: string,
  { site, store, ...deps }: ResearchDeps & { site?: SiteBrand; store?: ShopifyStore } = {},
): Promise<{ kit: BrandKit; warnings: string[] }> {
  const db = deps.db ?? supabaseAdmin();
  const brand = await getBrand(brandId, { db });
  const warnings: string[] = [];

  const [siteBrand, shop, products] = await Promise.all([
    site ?? scrapeBrandSite(brand, { ...deps, db }),
    store ?? detectShopifyStore(brand.store_url, deps),
    db
      .from("products")
      .select("title, product_type, tags, price_min_cents, available, variants")
      .eq("brand_id", brandId)
      .is("archived_at", null)
      .order("title")
      .then(({ data, error }) => {
        if (error) throw error;
        return data;
      }),
  ]);

  const material: ResearchMaterial = {
    shop: { name: shop?.name ?? brand.name, description: shop?.description ?? null, currency: shop?.currency ?? null },
    site: siteBrand,
    catalog: summarizeCatalog(products),
  };
  const model = deps.model ?? models.research;
  const modelId = typeof model === "string" ? model : model.modelId;

  const [draft, logo] = await Promise.all([
    runJob(
      { brandId, kind: "brand_research", model: modelId, input: { catalog: material.catalog, site_url: siteBrand.url } as Json },
      async () => {
        const result = await generateText({
          model,
          system: RESEARCH_SYSTEM,
          prompt: buildResearchPrompt(material),
          output: Output.object({ schema: kitDraftSchema }),
        });
        return {
          result: result.output,
          output: {
            draft: result.output,
            generation_id: gatewayGenerationId(result.providerMetadata as never),
            usage: { input_tokens: result.usage.inputTokens ?? null, output_tokens: result.usage.outputTokens ?? null },
          } as Json,
          costUsd: gatewayCostUsd(result.providerMetadata as never),
          model: result.response.modelId,
        };
      },
      { db },
    ),
    siteBrand.logo_url
      ? storeLogo(brandId, siteBrand.logo_url, { ...deps, db }).catch((e: unknown) => {
          warnings.push(`logo not stored: ${describeError(e)}`);
          return null;
        })
      : (warnings.push("no logo found on the site"), Promise.resolve(null)),
  ]);

  const corpus = quotableText(material);
  const scrapedByFirecrawl = (evidence: string) => ({ source: "scraped" as const, evidence, confidence: siteBrand.confidence });
  const fieldMeta: KitFieldMeta = {
    ...(logo && {
      logo: scrapedByFirecrawl(
        siteBrand.logo_url?.startsWith("data:") ? "Inline SVG logo on the homepage" : (logo.source_url ?? siteBrand.logo_url!),
      ),
    }),
    ...(siteBrand.colors.length > 0 && { colors: scrapedByFirecrawl("Firecrawl branding: site CSS colors") }),
    ...(siteBrand.fonts.length > 0 && { fonts: scrapedByFirecrawl("Firecrawl branding: site CSS fonts") }),
    voice: verifyProvenance(draft.voice, corpus),
    value_prop: verifyProvenance(draft.value_prop, corpus),
    audience: verifyProvenance(draft.audience, corpus),
    tone_tags: verifyProvenance(draft.tone_tags, corpus),
  };
  if (siteBrand.colors.length === 0) warnings.push("no brand colors found on the site");
  if (siteBrand.fonts.length === 0) warnings.push("no brand fonts found on the site");

  const { data: kit, error } = await db.rpc("create_brand_kit", {
    p_brand_id: brandId,
    p_kit: {
      logo_asset_id: logo?.id ?? null,
      colors: siteBrand.colors,
      fonts: siteBrand.fonts,
      voice: draft.voice.value.trim(),
      value_prop: draft.value_prop.value.trim(),
      audience: draft.audience.value.trim(),
      tone_tags: cleanToneTags(draft.tone_tags.value),
      field_meta: fieldMeta,
      research_raw: { shop: material.shop, site: siteBrand, catalog: material.catalog, draft, model: modelId, warnings },
      created_by: "research",
    } as Json,
  });
  if (error) throw error;
  return { kit, warnings };
}
