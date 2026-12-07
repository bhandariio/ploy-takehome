import "server-only";
import { createBrand, setBrandStatus } from "@/lib/research/brand";
import { type IngestSummary, ingestStore } from "@/lib/research/ingest";
import { extractBrandKit, scrapeBrandSite } from "@/lib/research/kit";
import type { Brand, BrandKit, ResearchDeps } from "@/lib/research/types";

export { createBrand } from "@/lib/research/brand";
export { ingestStore } from "@/lib/research/ingest";
export { extractBrandKit, scrapeBrandSite } from "@/lib/research/kit";
export { UnsupportedStoreError } from "@/lib/research/types";

export type ResearchResult = { brand: Brand; ingest: IngestSummary; kit: BrandKit; warnings: string[] };

/**
 * URL -> brand with synced products and kit v(n), paused at needs_review.
 *
 *   ingesting     catalog sync and homepage scrape, in parallel
 *   researching   research model writes the kit
 *   needs_review  waiting for the user to confirm the kit
 *   failed        any step failed (details on the failed job)
 */
export async function researchBrand(
  url: string,
  deps: ResearchDeps & { workspaceId?: string } = {},
): Promise<ResearchResult> {
  const { brand, store } = await createBrand(url, deps);
  try {
    // allSettled: on failure, wait for the sibling step to finish recording
    // its job before marking the brand failed.
    const [ingest, site] = await Promise.allSettled([
      ingestStore(brand.id, { ...deps, store }),
      scrapeBrandSite(brand, deps),
    ]);
    if (ingest.status === "rejected") throw ingest.reason;
    if (site.status === "rejected") throw site.reason;

    await setBrandStatus(brand.id, "researching", deps);
    const { kit, warnings } = await extractBrandKit(brand.id, { ...deps, site: site.value, store });
    await setBrandStatus(brand.id, "needs_review", deps);

    return { brand: { ...brand, status: "needs_review", current_kit_id: kit.id }, ingest: ingest.value, kit, warnings };
  } catch (e) {
    await setBrandStatus(brand.id, "failed", deps).catch((statusError: unknown) =>
      console.error(`[research] could not mark ${brand.id} failed:`, statusError),
    );
    throw e;
  }
}
