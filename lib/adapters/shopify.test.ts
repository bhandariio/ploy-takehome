import { describe, expect, it, vi } from "vitest";
import {
  detectShopifyStore,
  fetchShopifyCatalog,
  myshopifyDomainIn,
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
      apiOrigin: LOOPY_ORIGIN,
      headless: false,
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
      apiOrigin: "https://shop.test",
      headless: false,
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

describe("headless Shopify (custom frontend, e.g. hiutdenim.co.uk)", () => {
  // Shaped like hiutdenim.co.uk: its own /products.json is a 404 page, its
  // homepage references hiut.myshopify.com, which serves the catalog.
  const hiutHomepage = `<html><head><link rel="preconnect" href="https://cdn.shopify.com"></head><body>
    <img src="https://cdn.shopify.com/s/files/1/0065/4242/files/SUPERZERO_MARI_FRONT.jpg">
    <script>window.config = { shop: "hiut.myshopify.com", checkout: "https://hiut.myshopify.com/cart" };</script>
    <a href="https://partner-shop.myshopify.com/x">partner</a></body></html>`;
  const hiutMeta = { name: "Hiut Denim Co.", currency: "GBP", domain: "hiut.myshopify.com", description: "We make the best jeans." };

  const hiut = (overrides: { apiBlocked?: boolean } = {}) =>
    fakeFetch((url) => {
      if (url.hostname === "hiutdenim.co.uk") {
        if (url.pathname === "/products.json") return html('<div class="route-error"><h1>Oops</h1><h2>404</h2></div>', 404);
        if (url.pathname === "/") return html(hiutHomepage);
      }
      if (url.hostname === "hiut.myshopify.com") {
        if (overrides.apiBlocked) return new Response("", { status: 401, headers: { "content-type": "text/html" } });
        if (url.pathname === "/products.json") {
          const page = Number(url.searchParams.get("page") ?? 1);
          return json({ products: page === 1 ? loopyProductsPage().products.slice(0, 2) : [] });
        }
        if (url.pathname === "/meta.json") return json(hiutMeta);
      }
    });

  it("finds the Shopify store behind the public site and keeps the public site as the brand", async () => {
    expect(await detectShopifyStore("https://hiutdenim.co.uk/", { fetch: hiut() })).toEqual({
      origin: "https://hiutdenim.co.uk",
      apiOrigin: "https://hiut.myshopify.com",
      headless: true,
      name: "Hiut Denim Co.",
      description: "We make the best jeans.",
      currency: "GBP",
    });
  });

  it("fetches the catalog from the Shopify store, with product links on the public site", async () => {
    const fetch = hiut();
    const store = (await detectShopifyStore("hiutdenim.co.uk", { fetch }))!;
    const { products } = await fetchShopifyCatalog(store, { fetch, pageSize: 2 });
    expect(products).toHaveLength(2);
    expect(products[0].url).toMatch(/^https:\/\/hiutdenim\.co\.uk\/products\//);
    expect(products[0].currency).toBe("GBP");
    expect(fetch.mock.calls.filter(([u]) => u.includes("products.json?limit=2")).every(([u]) => u.startsWith("https://hiut.myshopify.com/"))).toBe(true);
  });

  it("is not Shopify when the referenced store does not serve the catalog", async () => {
    expect(await detectShopifyStore("hiutdenim.co.uk", { fetch: hiut({ apiBlocked: true }) })).toBeNull();
  });

  it("picks the store a page references most often", () => {
    expect(myshopifyDomainIn(hiutHomepage)).toBe("hiut.myshopify.com");
    expect(myshopifyDomainIn("<html>no shopify here</html>")).toBeNull();
  });
});

describe("storeOrigin", () => {
  it.each([
    ["loopycases.com", "https://loopycases.com"],
    ["  https://www.loopycases.com/products/x?y=1 ", "https://www.loopycases.com"],
    ["http://shop.test", "http://shop.test"],
  ])("%s -> %s", (input, origin) => expect(storeOrigin(input)).toBe(origin));
});
