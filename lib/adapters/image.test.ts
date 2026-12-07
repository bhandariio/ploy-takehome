import { MockImageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { generateAdImage } from "@/lib/adapters/image";
import { gatewayCostUsd } from "@/lib/ai/cost";
import { loopyProductImage } from "@/test/fixtures/loopy";

const PNG_1PX = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
);

function mockModel(providerMetadata?: Record<string, Record<string, unknown>>) {
  const model = new MockImageModelV4({
    modelId: "openai/gpt-image-2",
    doGenerate: async () => ({
      images: [PNG_1PX],
      warnings: [],
      response: { timestamp: new Date(), modelId: "openai/gpt-image-2", headers: {} },
      providerMetadata: { openai: { images: [{}] }, ...providerMetadata } as never,
      usage: { inputTokens: 795, outputTokens: 343, totalTokens: 1138 },
    }),
  });
  const calls: Parameters<MockImageModelV4["doGenerate"]>[0][] = [];
  const doGenerate = model.doGenerate;
  model.doGenerate = (opts) => {
    calls.push(opts);
    return doGenerate(opts);
  };
  return { model, calls };
}

// Shape returned by the gateway for a BYOK OpenAI call (captured 2026-12-07).
const gatewayMeta = { gateway: { cost: "0", marketCost: "0.016569", generationId: "gen_01M98SJE12JKEEVH98ST9G24K4" } };

describe("generateAdImage", () => {
  it("sends product photos as reference images at portrait size", async () => {
    const { model, calls } = mockModel(gatewayMeta);
    const ref = loopyProductImage();
    const out = await generateAdImage({ prompt: "on a marble vanity", referenceImages: [ref], model });

    expect(calls).toHaveLength(1);
    expect(calls[0].prompt).toBe("on a marble vanity");
    expect(calls[0].size).toBe("1024x1536");
    expect(calls[0].files).toHaveLength(1);
    expect(calls[0].files?.[0]).toMatchObject({ type: "file", mediaType: "image/jpeg" });

    expect(out).toMatchObject({
      mediaType: "image/png",
      modelId: "openai/gpt-image-2",
      costUsd: 0.016569,
      generationId: "gen_01M98SJE12JKEEVH98ST9G24K4",
      usage: { inputTokens: 795, outputTokens: 343, totalTokens: 1138 },
    });
    expect(out.bytes).toEqual(PNG_1PX);
  });

  it("sends a plain prompt when there are no reference images", async () => {
    const { model, calls } = mockModel();
    const out = await generateAdImage({ prompt: "abstract pastel gradient", model, size: "1024x1024" });
    expect(calls[0].files).toBeUndefined();
    expect(calls[0].size).toBe("1024x1024");
    expect(out.costUsd).toBeNull();
  });
});

describe("gatewayCostUsd", () => {
  it("prefers marketCost (BYOK reports cost 0)", () => {
    expect(gatewayCostUsd(gatewayMeta)).toBe(0.016569);
  });
  it("falls back to cost, and to null when nothing is reported", () => {
    expect(gatewayCostUsd({ gateway: { cost: "0.0042" } })).toBe(0.0042);
    expect(gatewayCostUsd({ gateway: { marketCost: "n/a" } })).toBeNull();
    expect(gatewayCostUsd(undefined)).toBeNull();
  });
});
