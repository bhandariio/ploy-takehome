import { describe, expect, it } from "vitest";
import { type AgentState, buildSystemPrompt } from "@/lib/agent/prompt";

const researched: AgentState = {
  brand: { name: "Loopy®Cases", domain: "www.loopycases.com", storeUrl: "https://www.loopycases.com", status: "needs_review" },
  kit: {
    version: 1,
    createdBy: "research",
    values: {
      logo_asset_id: "6f1c2a52-6a2b-4d7e-9d0f-0d6c6f7c2b11",
      colors: [{ role: "primary", hex: "#8FE8B3" }],
      fonts: [{ family: "Exo2", role: "heading" }],
      voice: "Chatty and upbeat.",
      value_prop: "A grip case that stops drops.",
      audience: "Style-conscious iPhone owners.",
      tone_tags: ["playful"],
    },
    fieldMeta: { audience: { source: "inferred", evidence: "Imagery", confidence: null } },
    logoSource: "https://www.loopycases.com/cdn/shop/files/2026-xmas-Loopy-logo-site.png",
  },
  catalog: {
    product_count: 238,
    available_count: 238,
    on_sale_count: 109,
    product_types: [{ type: "cases", count: 213 }],
    price_cents: { min: 499, median: 4299, max: 4599 },
    top_tags: [],
    sample_titles: [],
  },
  campaigns: [],
  today: "2026-12-07",
  ads: [],
  memory: [],
};

describe("buildSystemPrompt", () => {
  it("tells the agent to research first when there is no kit", () => {
    const prompt = buildSystemPrompt({ ...researched, brand: { ...researched.brand, status: "ingesting" }, kit: null, catalog: null });
    expect(prompt).toContain("No brand kit yet.");
    expect(prompt).toContain("call researchStore right away");
  });

  it("includes the current kit with provenance and the logo source", () => {
    const prompt = buildSystemPrompt(researched);
    expect(prompt).toContain("Status: Researched. The kit is waiting for the user's review.");
    expect(prompt).toContain("Audience [inferred]: Style-conscious iPhone owners.");
    expect(prompt).toContain("2026-xmas-Loopy-logo-site.png");
    expect(prompt).toContain("Catalog: 238 products (238 in stock, 109 on sale)");
  });

  it("never contains an em dash, which the agent is told not to use", () => {
    expect(buildSystemPrompt(researched)).not.toContain("—");
  });
});
