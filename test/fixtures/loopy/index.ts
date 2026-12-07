import { readFileSync } from "node:fs";
import type { Document } from "firecrawl";

/**
 * Real responses captured from https://www.loopycases.com on 2026-12-07:
 * - products.json: 9 of the store's 238 products from /products.json, chosen to
 *   cover sales, fake sales (compare_at <= price), per-variant prices, partial
 *   stock and a gift card. Unmodified.
 * - meta.json: /meta.json
 * - firecrawl-homepage.json: firecrawl.scrape(homepage, { formats: ["branding", "markdown"] })
 * - product-image.jpg: one product photo (200px wide)
 */
const dir = new URL("./", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, dir), "utf8");

export const loopyProductsPage = () => JSON.parse(read("products.json")) as { products: Record<string, unknown>[] };
export const loopyMeta = () => JSON.parse(read("meta.json")) as Record<string, unknown>;
export const loopyHomepage = () => JSON.parse(read("firecrawl-homepage.json")) as Document;
export const loopyProductImage = () => new Uint8Array(readFileSync(new URL("product-image.jpg", dir)));

export const LOOPY_ORIGIN = "https://www.loopycases.com";
