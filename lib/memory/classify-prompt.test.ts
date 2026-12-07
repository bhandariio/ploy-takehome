import { describe, expect, it } from "vitest";
import { buildClassifyPrompt, ruleFrom } from "@/lib/memory/classify-prompt";
import { adImagePrompt, brandCues } from "@/lib/creative/prompts";

describe("buildClassifyPrompt", () => {
  it("gives the ad, existing rules and the feedback", () => {
    const p = buildClassifyPrompt({
      feedback: "less busy backgrounds",
      ad: { productTitle: "Lace Floral", headline: "Romance you can hold", approach: "scene" },
      existingRules: ["Never show faces."],
    });
    expect(p).toContain('"Lace Floral", headline "Romance you can hold"');
    expect(p).toContain("- Never show faces.");
    expect(p).toMatch(/Feedback: less busy backgrounds$/);
  });

  it("says when there are no rules yet", () => {
    expect(buildClassifyPrompt({ feedback: "x", ad: { productTitle: "P", headline: "H", approach: "photo" }, existingRules: [] })).toContain(
      "No brand rules yet.",
    );
  });
});

describe("ruleFrom", () => {
  it("keeps lasting rules, trimmed and collapsed", () => {
    expect(ruleFrom({ lasting: true, rule: "  Keep backgrounds   simple. ", imageChange: null })).toBe("Keep backgrounds simple.");
  });
  it("drops one-off feedback and empty rules", () => {
    expect(ruleFrom({ lasting: false, rule: "Keep backgrounds simple.", imageChange: "x" })).toBeNull();
    expect(ruleFrom({ lasting: true, rule: "   ", imageChange: null })).toBeNull();
    expect(ruleFrom({ lasting: true, rule: null, imageChange: null })).toBeNull();
  });
  it("caps very long rules", () => {
    expect(ruleFrom({ lasting: true, rule: "a".repeat(300), imageChange: null })!.length).toBe(200);
  });
});

describe("adImagePrompt revisions", () => {
  const base = {
    brandName: "Loopy",
    productTitle: "Lace Floral",
    variantTitle: null,
    productType: "cases",
    scene: "On a cafe table in morning light.",
    brandCues: brandCues({ tone_tags: ["playful", "cute"], audience: "Women 22 to 40" }),
    rules: ["Keep backgrounds simple and uncluttered."],
    hasLifestyleReference: true,
  };

  it("adds the requested change and the brand rules to scene prompts", () => {
    const p = adImagePrompt({ ...base, approach: "scene", revision: "Fewer props." });
    expect(p).toContain("Change from the previous version: Fewer props.");
    expect(p).toContain("The brand asked for: Keep backgrounds simple and uncluttered.");
    expect(p).toContain("Brand feel: playful, cute; for Women 22 to 40.");
  });

  it("applies the change only to the added areas of a real photo", () => {
    const p = adImagePrompt({ ...base, approach: "photo", revision: "Plainer wall." });
    expect(p).toContain("For the added areas: Plainer wall.");
    expect(p).toContain("Keep every part of the original photo exactly unchanged");
  });

  it("is unchanged without a revision", () => {
    expect(adImagePrompt({ ...base, approach: "scene" })).not.toContain("Change from the previous version");
  });
});
