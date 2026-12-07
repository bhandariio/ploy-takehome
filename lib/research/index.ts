import "server-only";
import type { ShopifyStore } from "@/lib/adapters/shopify";
import { createBrand, setBrandStatus } from "@/lib/research/brand";
import { type IngestSummary, ingestStore } from "@/lib/research/ingest";
import { extractBrandKit, scrapeBrandSite } from "@/lib/research/kit";
import type { Brand, BrandKit, ResearchDeps } from "@/lib/research/types";

export { createBrand, findBrandByStore } from "@/lib/research/brand";
export { ingestStore } from "@/lib/research/ingest";
export { extractBrandKit, scrapeBrandSite } from "@/lib/research/kit";
export { UnsupportedStoreError } from "@/lib/research/types";

export type ResearchResult = { brand: Brand; ingest: IngestSummary; kit: BrandKit; warnings: string[] };

/** The three visible research steps, in the order the UI lists them. */
export type ResearchStep = "catalog" | "site" | "kit";

export type ResearchProgress =
  | { step: ResearchStep; status: "running" }
  | { step: ResearchStep; status: "done"; detail: string }
  | { step: ResearchStep; status: "failed"; detail: string };

export type RunResearchOptions = ResearchDeps & {
  /** Skips re-detecting the store when the caller already did. */
  store?: ShopifyStore;
  onProgress?: (event: ResearchProgress) => void;
};

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Researches an existing brand: catalog sync and homepage scrape in parallel,
 * then the research model writes the kit. Ends at needs_review.
 *
 *   ingesting     catalog sync and homepage scrape, in parallel
 *   researching   research model writes the kit
 *   needs_review  waiting for the user to confirm the kit
 *   failed        any step failed (details on the failed job)
 */
export async function runResearch(
  brand: Pick<Brand, "id" | "store_url" | "name">,
  { store, onProgress, ...deps }: RunResearchOptions = {},
): Promise<Omit<ResearchResult, "brand">> {
  const progress = (event: ResearchProgress) => onProgress?.(event);
  try {
    await setBrandStatus(brand.id, "ingesting", deps);
    progress({ step: "catalog", status: "running" });
    progress({ step: "site", status: "running" });

    // allSettled: on failure, wait for the sibling step to finish recording
    // its job before marking the brand failed.
    const [ingest, site] = await Promise.allSettled([
      ingestStore(brand.id, { ...deps, store }).then(
        (summary) => {
          progress({ step: "catalog", status: "done", detail: `${summary.fetched} products` });
          return summary;
        },
        (e: unknown) => {
          progress({ step: "catalog", status: "failed", detail: message(e) });
          throw e;
        },
      ),
      scrapeBrandSite(brand, deps).then(
        (result) => {
          progress({ step: "site", status: "done", detail: new URL(result.url).hostname });
          return result;
        },
        (e: unknown) => {
          progress({ step: "site", status: "failed", detail: message(e) });
          throw e;
        },
      ),
    ]);
    if (ingest.status === "rejected") throw ingest.reason;
    if (site.status === "rejected") throw site.reason;

    await setBrandStatus(brand.id, "researching", deps);
    progress({ step: "kit", status: "running" });
    const { kit, warnings } = await extractBrandKit(brand.id, { ...deps, site: site.value, store }).catch((e: unknown) => {
      progress({ step: "kit", status: "failed", detail: message(e) });
      throw e;
    });
    progress({ step: "kit", status: "done", detail: `v${kit.version}` });
    await setBrandStatus(brand.id, "needs_review", deps);

    return { ingest: ingest.value, kit, warnings };
  } catch (e) {
    await setBrandStatus(brand.id, "failed", deps).catch((statusError: unknown) =>
      console.error(`[research] could not mark ${brand.id} failed:`, statusError),
    );
    throw e;
  }
}

/** URL -> brand with synced products and kit v(n), paused at needs_review. */
export async function researchBrand(
  url: string,
  deps: RunResearchOptions & { workspaceId?: string } = {},
): Promise<ResearchResult> {
  const { brand, store } = await createBrand(url, deps);
  const result = await runResearch(brand, { ...deps, store });
  return { brand: { ...brand, status: "needs_review", current_kit_id: result.kit.id }, ...result };
}
