import { describe, expect, it, vi } from "vitest";
import {
  detectShopifyStore,
  fetchShopifyCatalog,
  normalizeShopifyProduct,
  storeOrigin,
} from "@/lib/adapters/shopify";
import { LOOPY_ORIGIN, loopyMeta, loopyProductsPage } from "@/test/fixtures/loopy";
import { fakeFetch, html, json, redirected } from "@/test/fake-fetch";

const ctx = { origin: LOOPY_ORIGIN, currency: "USD" };
const raw = (handle: string) => {
  const p = loopyProductsPage().products.find((x) => x.handle === handle);
  if (!p) throw new Error(`fixture has no ${handle}`);
  return p;
};
const noSleep = vi.fn(async () => {});

describe("normalizeShopifyProduct (Loopy fixtures)", () => {
  it("maps a product with sale prices", () => {
    const p = normalizeShopifyProduct(raw("daisies"), ctx);
    expect(p).toMatchObject({
      source: "shopify",
      external_id: "7825197203639",
      handle: "daisies",
      product_type: "cases",
      currency: "USD",
      url: "https://www.loopycases.com/products/daisies",
      price_min_cents: 3599,
      price_max_cents: 3599,
      available: true,
    });
    expect(p.tags).toContain("last call");
    expect(p.variants[0]).toEqual({
      id: "43287526015159",
      title: 'Apple / iPhone 11 Pro Max (6.5" Screen) / Righty',
      sku: expect.any(String),
      options: ["Apple", 'iPhone 11 Pro Max (6.5" Screen)', "Righty"],
      price_cents: 3599,
      compare_at_cents: 3999,
      available: true,
      image_id: "38036838154423",
    });
    expect(p.images).toHaveLength(9);
    expect(p.images[0].src).toMatch(/^https:\/\/cdn\.shopify\.com\//);
    expect(p.raw).toEqual(raw("daisies"));
  });

  it("does not treat compare_at <= price as a sale", () => {
    const p = normalizeShopifyProduct(raw("etched-super-loops"), ctx);
    expect(p.variants.map((v) => [v.price_cents, v.compare_at_cents])).toEqual([
      [699, null],
      [699, null],
      [699, null],
    ]);
  });

  it("takes the price range across variants and is available if any variant is", () => {
    const p = normalizeShopifyProduct(raw("loopy-charging-cables-type-c-1-1m"), ctx);
    expect([p.price_min_cents, p.price_max_cents]).toEqual([999, 1499]);
    expect(p.variants.map((v) => v.available)).toEqual([true, false, false]);
    expect(p.available).toBe(true);
    expect(p.variants.every((v) => v.compare_at_cents === 1999)).toBe(true);
  });

  it("handles a gift card with many denominations", () => {
    const p = normalizeShopifyProduct(raw("gift-card"), ctx);
    expect([p.price_min_cents, p.price_max_cents]).toEqual([2500, 25000]);
    expect(p.product_type).toBe("Gift Card");
  });

  it("turns body_html into plain text", () => {
    expect(normalizeShopifyProduct(raw("lace-floral"), ctx).description).toBe("A modern take on a classic floral.");
  });

  it("normalizes protocol-relative images and comma-separated tags (older stores)", () => {
    const p = normalizeShopifyProduct(
      {
        ...raw("black-marble"),
        tags: "new, cases ,new",
        images: [{ id: 1, src: "//cdn.shopify.com/a.jpg", position: 2 }, { id: 2, src: "https://x/b.jpg", position: 1 }],
      },
      ctx,
    );
    expect(p.tags).toEqual(["new", "cases"]);
    expect(p.images.map((i) => i.src)).toEqual(["https://x/b.jpg", "https://cdn.shopify.com/a.jpg"]);
  });

  it("rejects a product without variants", () => {
    expect(() => normalizeShopifyProduct({ ...raw("daisies"), variants: [] }, ctx)).toThrow();
  });
});

describe("fetchShopifyCatalog", () => {
  it("pages until a short page and returns every fixture product", async () => {
    const all = loopyProductsPage().products;
    const fetch = fakeFetch((url) => {
      if (url.pathname !== "/products.json") return;
      const limit = Number(url.searchParams.get("limit"));
      const page = Number(url.searchParams.get("page"));
      return json({ products: all.slice((page - 1) * limit, page * limit) });
    });

    const { products, skipped } = await fetchShopifyCatalog(ctx, { fetch, pageSize: 4 });

    expect(products.map((p) => p.handle)).toEqual(all.map((p) => p.handle));
    expect(skipped).toEqual([]);
    // 9 products at 4 per page: pages 1, 2 full, page 3 short -> stop.
    expect(fetch.mock.calls.map(([u]) => new URL(u).searchParams.get("page"))).toEqual(["1", "2", "3"]);
  });

  it("skips invalid products instead of failing the sync, and dedupes", async () => {
    const [a, b] = loopyProductsPage().products;
    const fetch = fakeFetch(() => json({ products: [a, { id: 99, title: "broken" }, a, b] }));
    const { products, skipped } = await fetchShopifyCatalog(ctx, { fetch });
    expect(products).toHaveLength(2);
    expect(skipped).toEqual([{ id: "99", reason: expect.any(String) }]);
  });

  it("surfaces bot protection instead of returning an empty catalog", async () => {
    const fetch = fakeFetch(() => html("<title>Verifying your connection...</title>", 403));
    await expect(fetchShopifyCatalog(ctx, { fetch, sleep: noSleep })).rejects.toThrow(/bot protection/);
  });
});

describe("detectShopifyStore", () => {
  it("uses the primary domain from meta.json, whatever hostname was typed", async () => {
    // loopycases.com serves products.json itself (no redirect); meta.json names www as primary.
    const fetch = fakeFetch((url) => {
      if (url.pathname === "/products.json") return json({ products: loopyProductsPage().products.slice(0, 1) });
      if (url.pathname === "/meta.json") return json(loopyMeta());
    });

    expect(await detectShopifyStore("loopycases.com/collections/all", { fetch })).toEqual({
      origin: LOOPY_ORIGIN,
      name: "Loopy®Cases",
      description: expect.stringContaining("Trusted since 2012"),
      currency: "USD",
    });
    expect(fetch.mock.calls.map(([u]) => u)).toEqual([
      "https://loopycases.com/products.json?limit=1",
      "https://loopycases.com/meta.json",
    ]);
  });

  it("falls back to where redirects ended when meta.json has no domain", async () => {
    const fetch = fakeFetch((url) => {
      if (url.pathname === "/products.json")
        return redirected(json({ products: [] }), "https://www.shop.test/products.json?limit=1");
      if (url.href === "https://www.shop.test/meta.json") return json({ name: "Shop", currency: "eur" });
    });
    expect(await detectShopifyStore("shop.test", { fetch })).toMatchObject({
      origin: "https://www.shop.test",
      currency: "EUR",
    });
  });

  it("returns null for a site that is not Shopify", async () => {
    expect(await detectShopifyStore("https://example.com", { fetch: fakeFetch(() => undefined) })).toBeNull();
    expect(await detectShopifyStore("https://example.com", { fetch: fakeFetch(() => html("<html/>")) })).toBeNull();
    expect(await detectShopifyStore("https://example.com", { fetch: fakeFetch(() => json({ items: [] })) })).toBeNull();
  });

  it("still detects the store when meta.json is unavailable (currency unknown)", async () => {
    const fetch = fakeFetch((url) => (url.pathname === "/products.json" ? json({ products: [] }) : undefined));
    expect(await detectShopifyStore("https://shop.test", { fetch })).toEqual({
      origin: "https://shop.test",
      name: null,
      description: null,
      currency: null,
    });
  });

  it("throws when blocked, so 'blocked' is not mistaken for 'not Shopify'", async () => {
    const fetch = fakeFetch(() => html("challenge", 403));
    await expect(detectShopifyStore("https://shop.test", { fetch, sleep: noSleep })).rejects.toThrow(/bot protection/);
  });
});

describe("storeOrigin", () => {
  it.each([
    ["loopycases.com", "https://loopycases.com"],
    ["  https://www.loopycases.com/products/x?y=1 ", "https://www.loopycases.com"],
    ["http://shop.test", "http://shop.test"],
  ])("%s -> %s", (input, origin) => expect(storeOrigin(input)).toBe(origin));
});
