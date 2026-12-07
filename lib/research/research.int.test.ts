import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { UnsupportedStoreError, ingestStore, researchBrand } from "@/lib/research";
import type { KitDraft } from "@/lib/research/kit-draft";
import { createTestWorkspace, localDb } from "@/test/db";
import { fakeFetch, json } from "@/test/fake-fetch";
import { loopyHomepage, loopyMeta, loopyProductImage, loopyProductsPage } from "@/test/fixtures/loopy";

const db = localDb();
let workspaceId: string;
let cleanup: () => Promise<void>;
beforeAll(async () => ({ workspaceId, cleanup } = await createTestWorkspace(db)));
afterAll(() => cleanup());

const allProducts = loopyProductsPage().products;

/** Loopy storefront: products.json serves `catalog`, meta.json, and images under /cdn/shop. */
function loopyStore(catalog: Record<string, unknown>[] = allProducts) {
  return fakeFetch((url) => {
    if (url.pathname === "/products.json") {
      const limit = Number(url.searchParams.get("limit"));
      const page = Number(url.searchParams.get("page") ?? 1);
      return json({ products: catalog.slice((page - 1) * limit, page * limit) });
    }
    if (url.pathname === "/meta.json") return json(loopyMeta());
    if (url.pathname.startsWith("/cdn/shop/")) return new Response(loopyProductImage(), { headers: { "content-type": "image/png" } });
  });
}

const firecrawl = () => ({ scrape: vi.fn(async () => loopyHomepage()) });

const draft: KitDraft = {
  voice: { value: "Chatty and upbeat.", source: "inferred", evidence: "Emoji-heavy headings." },
  value_prop: {
    value: "A grip case that stops drops.",
    source: "scraped",
    evidence: "Loopy® has a comfy finger loop that prevents drops, increases grip and reach",
  },
  // Labeled scraped, but this sentence is not on the site: must be downgraded.
  audience: { value: "Busy parents.", source: "scraped", evidence: "Made for busy parents everywhere" },
  tone_tags: { value: ["Playful", "playful", "Cheerful", "Cute"], source: "inferred", evidence: "Exclamation-heavy copy." },
};

function researchModel(output: KitDraft | Error = draft) {
  return new MockLanguageModelV4({
    modelId: "anthropic/claude-opus-5.5",
    doGenerate: async () => {
      if (output instanceof Error) throw output;
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        finishReason: { unified: "stop", raw: "end_turn" },
        usage: {
          inputTokens: { total: 9000, noCache: 9000, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 600, text: 600, reasoning: 0 },
        },
        providerMetadata: { gateway: { cost: "0.0789", generationId: "gen_test" } },
        warnings: [],
      };
    },
  });
}

const jobsFor = async (brandId: string) =>
  (await db.from("jobs").select("kind, status, cost_usd, error, output").eq("brand_id", brandId).order("created_at")).data!;

describe("researchBrand", () => {
  let brandId: string;

  it("creates the brand under its primary domain, syncs products and saves kit v1", async () => {
    const fetch = loopyStore();
    const result = await researchBrand("loopycases.com", { db, fetch, firecrawl: firecrawl(), model: researchModel(), workspaceId });
    brandId = result.brand.id;

    const { data: brand } = await db.from("brands").select("*").eq("id", brandId).single();
    expect(brand).toMatchObject({
      domain: "www.loopycases.com",
      store_url: "https://www.loopycases.com",
      name: "Loopy®Cases",
      platform: "shopify",
      status: "needs_review",
      current_kit_id: result.kit.id,
    });
    expect(result.ingest).toEqual({ fetched: 9, created: 9, updated: 0, archived: 0, skipped: 0 });

    expect(result.kit).toMatchObject({
      version: 1,
      created_by: "research",
      voice: "Chatty and upbeat.",
      value_prop: "A grip case that stops drops.",
      tone_tags: ["playful", "cheerful", "cute"],
      fonts: [
        { family: "Roboto", role: "body" },
        { family: "Exo2", role: "heading" },
      ],
    });
    expect(result.kit.colors).toContainEqual({ role: "primary", hex: "#8FE8B3" });

    const meta = result.kit.field_meta as Record<string, { source: string; evidence: string }>;
    expect(Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, v.source]))).toEqual({
      logo: "scraped",
      colors: "scraped",
      fonts: "scraped",
      voice: "inferred",
      value_prop: "scraped",
      audience: "inferred",
      tone_tags: "inferred",
    });
    expect(meta.audience.evidence).toMatch(/not found verbatim/);

    const { data: logo } = await db.from("assets").select("*").eq("id", result.kit.logo_asset_id!).single();
    expect(logo).toMatchObject({ kind: "logo", brand_id: brandId });
    // Requested without Shopify's ?height=160 resize parameter.
    expect(logo!.source_url).toBe("https://www.loopycases.com/cdn/shop/files/2026-xmas-Loopy-logo-site.png?v=1795231896");

    const jobs = await jobsFor(brandId);
    expect(jobs.map((j) => [j.kind, j.status]).sort()).toEqual([
      ["brand_research", "succeeded"],
      ["crawl", "succeeded"],
      ["product_sync", "succeeded"],
    ]);
    expect(jobs.find((j) => j.kind === "brand_research")!.cost_usd).toBe(0.0789);
    expect(jobs.find((j) => j.kind === "crawl")!.output).toMatchObject({ credits_used: 1 });
  });

  it("re-run: same brand, updates products in place, archives removed ones, adds kit v2", async () => {
    const [removedA, removedB, changed, ...rest] = allProducts;
    const changedVariants = (changed.variants as Record<string, unknown>[]).map((v) => ({ ...v, price: "1.00" }));
    const catalog = [{ ...changed, title: "Renamed", variants: changedVariants }, ...rest];
    const fetch = loopyStore(catalog);

    const result = await researchBrand("https://www.loopycases.com/collections/all", {
      db, fetch, firecrawl: firecrawl(), model: researchModel(), workspaceId,
    });

    expect(result.brand.id).toBe(brandId);
    expect(result.ingest).toEqual({ fetched: 7, created: 0, updated: 7, archived: 2, skipped: 0 });
    expect(result.kit.version).toBe(2);

    const { data: products } = await db.from("products").select("external_id, title, price_min_cents, archived_at").eq("brand_id", brandId);
    expect(products).toHaveLength(9);
    const archived = products!.filter((p) => p.archived_at).map((p) => p.external_id).sort();
    expect(archived).toEqual([String(removedA.id), String(removedB.id)].sort());
    expect(products!.find((p) => p.external_id === String(changed.id))).toMatchObject({ title: "Renamed", price_min_cents: 100 });

    const { count: brands } = await db.from("brands").select("*", { count: "exact", head: true }).eq("workspace_id", workspaceId);
    expect(brands).toBe(1);
    // Logo already stored: not downloaded again.
    expect(fetch.mock.calls.some(([u]) => u.includes("/cdn/shop/"))).toBe(false);
  });

  it("un-archives a product that comes back", async () => {
    const summary = await ingestStore(brandId, { db, fetch: loopyStore() });
    expect(summary).toEqual({ fetched: 9, created: 0, updated: 9, archived: 0, skipped: 0 });
    const { count } = await db.from("products").select("*", { count: "exact", head: true }).eq("brand_id", brandId).not("archived_at", "is", null);
    expect(count).toBe(0);
  });

  it("never archives on an empty catalog", async () => {
    await expect(ingestStore(brandId, { db, fetch: loopyStore([]) })).rejects.toThrow(/returned no products/);
    const { count } = await db.from("products").select("*", { count: "exact", head: true }).eq("brand_id", brandId).is("archived_at", null);
    expect(count).toBe(9);
    expect((await jobsFor(brandId)).at(-1)).toMatchObject({ kind: "product_sync", status: "failed" });
  });

  it("marks the brand failed and records the failed job when the model call fails", async () => {
    await expect(
      researchBrand("loopycases.com", {
        db, fetch: loopyStore(), firecrawl: firecrawl(), model: researchModel(new Error("overloaded")), workspaceId,
      }),
    ).rejects.toThrow("overloaded");

    const { data: brand } = await db.from("brands").select("status, current_kit_id").eq("id", brandId).single();
    expect(brand!.status).toBe("failed");
    const { data: kits } = await db.from("brand_kits").select("version").eq("brand_id", brandId);
    expect(kits).toHaveLength(2); // no new kit; current stays v2
    expect((await jobsFor(brandId)).filter((j) => j.kind === "brand_research").at(-1)).toMatchObject({
      status: "failed",
      error: "overloaded",
    });
  });

  it("rejects a store that is not Shopify without creating a brand", async () => {
    await expect(
      researchBrand("example.com", { db, fetch: fakeFetch(() => undefined), firecrawl: firecrawl(), model: researchModel(), workspaceId }),
    ).rejects.toBeInstanceOf(UnsupportedStoreError);
    const { data } = await db.from("brands").select("domain").eq("workspace_id", workspaceId);
    expect(data).toEqual([{ domain: "www.loopycases.com" }]);
  });
});
