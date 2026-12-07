import { describe, expect, it } from "vitest";
import { toSiteBrand } from "@/lib/adapters/firecrawl";
import { normalizeShopifyProduct } from "@/lib/adapters/shopify";
import {
  buildResearchPrompt,
  cleanToneTags,
  fullSizeImageUrl,
  quotableText,
  summarizeCatalog,
  verifyProvenance,
} from "@/lib/research/kit-draft";
import { LOOPY_ORIGIN, loopyHomepage, loopyMeta, loopyProductsPage } from "@/test/fixtures/loopy";

const products = loopyProductsPage().products.map((p) => normalizeShopifyProduct(p, { origin: LOOPY_ORIGIN, currency: "USD" }));
const site = toSiteBrand(loopyHomepage(), LOOPY_ORIGIN);
const meta = loopyMeta() as { name: string; description: string };
const material = {
  shop: { name: meta.name, description: meta.description, currency: "USD" },
  site,
  catalog: summarizeCatalog(products),
};

describe("summarizeCatalog (Loopy fixtures)", () => {
  const summary = material.catalog;

  it("counts products, stock and real sales", () => {
    expect(summary).toMatchObject({ product_count: 9, available_count: 9, on_sale_count: 4 });
  });

  it("ranks product types and computes the price spread", () => {
    expect(summary.product_types[0]).toEqual({ type: "cases", count: 4 });
    expect(summary.price_cents).toEqual({ min: 500, median: 2500, max: 4299 });
  });

  it("lists in-stock titles first and lowercases tags", () => {
    const unavailable = { ...products[0], title: "Sold Out Thing", available: false };
    const s = summarizeCatalog([unavailable, ...products]);
    expect(s.sample_titles.at(-1)).toBe("Sold Out Thing");
    expect(s.top_tags.every((t) => t === t.toLowerCase())).toBe(true);
  });

  it("leaves free items out of the price range", () => {
    const free = { ...products[0], title: "Free repair voucher", price_min_cents: 0 };
    expect(summarizeCatalog([free, ...products]).price_cents).toEqual({ min: 500, median: 2500, max: 4299 });
  });

  it("handles an empty catalog", () => {
    expect(summarizeCatalog([])).toMatchObject({ product_count: 0, price_cents: null, product_types: [] });
  });
});

describe("buildResearchPrompt", () => {
  const prompt = buildResearchPrompt(material);

  it("includes the store, catalog and homepage text in separated sections", () => {
    expect(prompt).toContain("Name: Loopy®Cases");
    expect(prompt).toContain("# Catalog (9 products, 9 in stock, 4 on sale)");
    expect(prompt).toContain("Prices: 5.00 USD to 42.99 USD, median 25.00 USD");
    expect(prompt).toContain("- Daisies");
    expect(prompt).toMatch(/\n\n# Homepage text\n/);
  });

  it("omits missing optional lines instead of printing null", () => {
    const p = buildResearchPrompt({ ...material, shop: { name: null, description: null, currency: null }, site: { ...site, personality: null } });
    expect(p).not.toMatch(/null|undefined|false/);
    expect(p).not.toContain("Store description");
  });
});

describe("verifyProvenance", () => {
  const corpus = quotableText(material);

  it("keeps scraped when the quote is on the site (case, spacing and quote marks ignored)", () => {
    const quote = "Loopy® has a comfy finger loop that prevents drops";
    expect(verifyProvenance({ source: "scraped", evidence: `“${quote.toUpperCase()}”` }, corpus)).toMatchObject({
      source: "scraped",
    });
  });

  it("downgrades a scraped label whose quote is not on the site", () => {
    expect(verifyProvenance({ source: "scraped", evidence: "The #1 case brand in America" }, corpus)).toEqual({
      source: "inferred",
      evidence: "The #1 case brand in America (not found verbatim on the site)",
      confidence: null,
    });
  });

  it("downgrades quotes too short to prove anything", () => {
    expect(verifyProvenance({ source: "scraped", evidence: "Loopy" }, corpus).source).toBe("inferred");
  });

  it("passes inferred through", () => {
    expect(verifyProvenance({ source: "inferred", evidence: "Based on the emoji-heavy copy." }, corpus)).toEqual({
      source: "inferred",
      evidence: "Based on the emoji-heavy copy.",
      confidence: null,
    });
  });
});

describe("helpers", () => {
  it("cleanToneTags dedupes, lowercases and caps at 6", () => {
    expect(cleanToneTags(["Playful", "playful ", "Bold", "a", "b", "c", "d", "e"])).toEqual(["playful", "bold", "a", "b", "c", "d"]);
  });

  it("fullSizeImageUrl drops Shopify resize params and leaves other hosts alone", () => {
    expect(fullSizeImageUrl("https://www.loopycases.com/cdn/shop/files/logo.png?height=160&v=1795231896")).toBe(
      "https://www.loopycases.com/cdn/shop/files/logo.png?v=1795231896",
    );
    expect(fullSizeImageUrl("https://cdn.shopify.com/s/files/a.jpg?width=200&crop=center")).toBe("https://cdn.shopify.com/s/files/a.jpg");
    expect(fullSizeImageUrl("https://example.com/logo.png?height=160")).toBe("https://example.com/logo.png?height=160");
  });
});
