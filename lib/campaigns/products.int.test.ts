import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { searchProducts } from "@/lib/campaigns/products";
import { createTestBrand, localDb } from "@/test/db";

// More products than the API returns in one response (max_rows: 1000).
const COUNT = 1050;

const db = localDb();
let brandId: string;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  ({ brand: { id: brandId }, cleanup } = await createTestBrand(db));
  const rows = Array.from({ length: COUNT }, (_, i) => ({
    brand_id: brandId,
    source: "shopify",
    external_id: String(i + 1),
    title: `Tee ${String(i).padStart(4, "0")}`,
    price_min_cents: 2000,
    currency: "USD",
    available: true,
  }));
  rows[COUNT - 1].title = "Zebra socks"; // sorts after every "Tee", past the first 1000
  const { error } = await db.from("products").insert(rows);
  if (error) throw error;
});
afterAll(async () => {
  await cleanup();
});

describe("searchProducts on a catalog over the API row cap", () => {
  it("counts and searches every product, not just the first 1000", async () => {
    const all = await searchProducts(brandId, {}, { db });
    expect(all.total).toBe(COUNT);

    const zebra = await searchProducts(brandId, { query: "zebra" }, { db });
    expect(zebra.products.map((p) => p.title)).toEqual(["Zebra socks"]);
  });
});
