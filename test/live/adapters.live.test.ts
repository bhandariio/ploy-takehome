import { describe, expect, it } from "vitest";
import { scrapeSiteBrand } from "@/lib/adapters/firecrawl";
import { generateAdImage } from "@/lib/adapters/image";
import { inspectImage } from "@/lib/adapters/storage";
import { detectShopifyStore, fetchShopifyCatalog } from "@/lib/adapters/shopify";
import { fetchWithRetry } from "@/lib/http";

/**
 * Real calls against loopycases.com, Firecrawl and the AI Gateway.
 * Costs about 1 Firecrawl credit + one image (~$0.02). Run: npm run test:live
 */
const STORE = "loopycases.com";

describe("live: Loopy", () => {
  it("detects the Shopify store and fetches the full catalog", async () => {
    const store = await detectShopifyStore(STORE);
    expect(store).toMatchObject({ origin: "https://www.loopycases.com", currency: "USD" });

    const { products, skipped } = await fetchShopifyCatalog(store!);
    expect(skipped).toEqual([]);
    expect(products.length).toBeGreaterThan(100);
    expect(products.some((p) => p.variants.some((v) => v.compare_at_cents !== null))).toBe(true);
    expect(products.every((p) => p.images.every((i) => i.src.startsWith("https://")))).toBe(true);
  });

  it("scrapes branding with Firecrawl", async () => {
    const { brand, creditsUsed } = await scrapeSiteBrand(`https://www.${STORE}`);
    expect(brand.name).toMatch(/Loopy/);
    expect(brand.logo_url).toMatch(/^https:\/\//);
    expect(brand.colors.length).toBeGreaterThan(0);
    expect(brand.fonts.length).toBeGreaterThan(0);
    expect(creditsUsed).toBeGreaterThan(0);
  });

  it("generates an image from a real product photo through the gateway", async () => {
    const store = await detectShopifyStore(STORE);
    const { products } = await fetchShopifyCatalog(store!);
    const photo = products.find((p) => p.images.length > 0)!.images[0];
    const ref = new Uint8Array(await (await fetchWithRetry(`${photo.src}&width=512`)).arrayBuffer());

    const out = await generateAdImage({
      prompt: "Place this exact product on a sunlit pastel desk, product photography, no text.",
      referenceImages: [ref],
    });
    expect(inspectImage(out.bytes)).toMatchObject({ width: 1024, height: 1536 });
    expect(out.costUsd).toBeGreaterThan(0);
    expect(out.generationId).toMatch(/^gen_/);
  });
});
