import { readFileSync } from "node:fs";
import { MockImageModelV4, MockLanguageModelV4 } from "ai/test";
import sharp from "sharp";
import { vi } from "vitest";
import { normalizeShopifyProduct } from "@/lib/adapters/shopify";
import type { Db } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { fakeFetch } from "@/test/fake-fetch";
import { LOOPY_ORIGIN, loopyProductImage, loopyProductsPage } from "@/test/fixtures/loopy";

/** Shared setup for campaign, render and review integration tests: mocked models, a seeded brand. */

export const realFetch = globalThis.fetch;

/** Fonts come from Google at render time; tests serve a local TTF instead. Call in beforeAll. */
export function stubGoogleFonts() {
  const ttf = readFileSync(new URL("../node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf", import.meta.url));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://fonts.googleapis.com/")) {
      return new Response("src: url(https://fonts.gstatic.com/test.ttf) format('truetype');", { headers: { "content-type": "text/css" } });
    }
    if (url === "https://fonts.gstatic.com/test.ttf") return new Response(ttf);
    return realFetch(input, init);
  });
}

/** A brand kit and Loopy's "Lace Floral" product for an existing test brand; returns the product id. */
export async function seedKitAndProduct(db: Db, brandId: string): Promise<string> {
  const { error: kitError } = await db.rpc("create_brand_kit", {
    p_brand_id: brandId,
    p_kit: {
      colors: [{ role: "primary", hex: "#8FE8B3" }],
      fonts: [{ family: "Exo2", role: "heading" }],
      voice: "Chatty and upbeat.",
      value_prop: "A grip case that stops drops.",
      audience: "Women 22 to 40.",
      tone_tags: ["playful"],
      created_by: "research",
    } as Json,
  });
  if (kitError) throw kitError;

  const raw = loopyProductsPage().products.find((p) => p.handle === "lace-floral")!;
  const lace = normalizeShopifyProduct(raw, { origin: LOOPY_ORIGIN, currency: "USD" });
  const { data, error } = await db
    .from("products")
    .insert({
      ...lace,
      brand_id: brandId,
      images: lace.images as unknown as NonNullable<Json>,
      variants: lace.variants as unknown as NonNullable<Json>,
      raw: null,
      synced_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

export const storePhotos = () => fakeFetch(() => new Response(loopyProductImage(), { headers: { "content-type": "image/jpeg" } }));

const concept = (n: number) => ({
  hook: `Hook ${n}`,
  headline: `Headline ${n}`,
  cta: "Shop now",
  scene: `Scene ${n}`,
  variantId: null,
});

/** A language model mock that answers with `output` as JSON (structured output). */
export const jsonModel = (modelId: string, output: unknown, cost = "0.05") =>
  new MockLanguageModelV4({
    modelId,
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(output) }],
      finishReason: { unified: "stop", raw: "end_turn" },
      usage: {
        inputTokens: { total: 2000, noCache: 2000, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 400, text: 400, reasoning: 0 },
      },
      providerMetadata: { gateway: { cost } },
      warnings: [],
    }),
  });

export const copyModel = () => jsonModel("anthropic/claude-opus-5.5", { ads: [concept(1), concept(2), concept(3)] });

export const pngOf = async (width: number, height: number, background = "#8899aa") =>
  new Uint8Array(await sharp({ create: { width, height, channels: 3, background } }).png().toBuffer());

export const imageModel = async (background?: string) => {
  const png = await pngOf(1024, 1536, background);
  return new MockImageModelV4({
    modelId: "openai/gpt-image-2",
    doGenerate: async () => ({
      images: [png],
      warnings: [],
      response: { timestamp: new Date(), modelId: "openai/gpt-image-2", headers: {} },
      providerMetadata: { gateway: { marketCost: "0.024" } } as never,
    }),
  });
};

export const extendModel = async () => {
  const png = Buffer.from(await pngOf(768, 1376)).toString("base64");
  return new MockLanguageModelV4({
    modelId: "google/gemini-3-pro-image",
    doGenerate: async () => ({
      content: [{ type: "file", mediaType: "image/png", data: { type: "data", data: png } }],
      finishReason: { unified: "stop", raw: "STOP" },
      usage: {
        inputTokens: { total: 500, noCache: 500, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1300, text: 0, reasoning: 0 },
      },
      providerMetadata: { gateway: { cost: "0.14" } },
      warnings: [],
    }),
  });
};
