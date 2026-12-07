import { describe, expect, it } from "vitest";
import { normalizeShopifyProduct } from "@/lib/adapters/shopify";
import { type PlanProduct, buildPlanPrompt, matchConcepts, planSlots } from "@/lib/campaigns/plan";
import { pickButtonColor, pickHeadlineFont } from "@/lib/creative/brand-style";
import { headlineSize } from "@/lib/creative/compose";
import { extendPrompt, scenePrompt } from "@/lib/creative/prompts";
import { lifestylePhotos, pickVariant, realPhoto, sceneReferences, variantPackshot } from "@/lib/creative/references";
import { LOOPY_ORIGIN, loopyProductsPage } from "@/test/fixtures/loopy";

const catalog = loopyProductsPage().products.map((raw) => normalizeShopifyProduct(raw, { origin: LOOPY_ORIGIN, currency: "USD" }));
const byHandle = (handle: string) => catalog.find((p) => p.handle === handle)!;
const asPlan = (handle: string): PlanProduct => {
  const p = byHandle(handle);
  return {
    id: handle,
    title: p.title,
    productType: p.product_type,
    description: p.description,
    priceMinCents: p.price_min_cents,
    currency: p.currency,
    images: p.images,
    variants: p.variants,
  };
};

describe("reference photos", () => {
  const lace = byHandle("lace-floral");

  it("treats variant images as packshots and the rest as lifestyle photos", () => {
    const packshotIds = new Set(lace.variants.map((v) => v.image_id));
    const lifestyle = lifestylePhotos(lace);
    expect(lifestyle.length).toBe(lace.images.length - packshotIds.size);
    expect(lifestyle.every((i) => !packshotIds.has(i.id))).toBe(true);
    expect(realPhoto(lace)).toEqual(lifestyle[0]);
  });

  it("uses the variant's own packshot first, then one lifestyle photo", () => {
    const variant = pickVariant(lace, null)!;
    const refs = sceneReferences(lace, variant);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toEqual(variantPackshot(lace, variant));
    expect(lifestylePhotos(lace)).toContainEqual(refs[1]);
  });

  it("keeps a requested in-stock variant and ignores unknown ids", () => {
    const wanted = lace.variants.filter((v) => v.available)[3];
    expect(pickVariant(lace, wanted.id)?.id).toBe(wanted.id);
    expect(pickVariant(lace, "nope")?.available).toBe(true);
  });

  it("has no real photo when every image belongs to a variant", () => {
    const label = byHandle("close-the-loop-label");
    expect(realPhoto({ images: label.images, variants: label.variants })).toBeNull();
  });
});

describe("planSlots", () => {
  it("makes 2 scenes and 1 real photo, the photo last", () => {
    expect(planSlots([asPlan("lace-floral")])).toEqual([
      { productId: "lace-floral", approach: "scene" },
      { productId: "lace-floral", approach: "scene" },
      { productId: "lace-floral", approach: "photo" },
    ]);
  });

  it("spreads ads across products and gives the photo to one that has a lifestyle shot", () => {
    const slots = planSlots([asPlan("close-the-loop-label"), asPlan("black-marble"), asPlan("lace-floral")]);
    expect(slots.map((s) => s.productId).sort()).toEqual(["black-marble", "close-the-loop-label", "lace-floral"]);
    const photo = slots.find((s) => s.approach === "photo")!;
    expect(realPhoto(asPlan(photo.productId))).not.toBeNull();
    expect(slots.at(-1)).toEqual(photo);
  });

  it("uses 3 scenes when no product has a lifestyle photo", () => {
    expect(planSlots([asPlan("close-the-loop-label")]).every((s) => s.approach === "scene")).toBe(true);
  });

  it("needs at least one product", () => {
    expect(() => planSlots([])).toThrow();
  });
});

describe("matchConcepts", () => {
  const concept = { hook: "h", headline: " Romance you can hold ", cta: "Shop now ", scene: "s", variantId: null };
  it("keeps one concept per slot and trims copy", () => {
    const slots = planSlots([asPlan("lace-floral")]);
    const matched = matchConcepts(slots, [concept, concept, concept, concept]);
    expect(matched).toHaveLength(3);
    expect(matched[0]).toMatchObject({ headline: "Romance you can hold", cta: "Shop now" });
  });
  it("fails when the planner returns too few ads", () => {
    expect(() => matchConcepts(planSlots([asPlan("lace-floral")]), [concept])).toThrow("expected 3");
  });
});

describe("prompts", () => {
  const scene = scenePrompt({
    brandName: "Loopy",
    productTitle: "Lace Floral",
    variantTitle: "iPhone 17 Pro",
    productType: "cases",
    scene: "A candlelit wine bar.",
    brandCues: "playful, cheerful",
    rules: ["No people's faces"],
    hasLifestyleReference: true,
  });

  it("asks for exact reproduction, full bleed and no text", () => {
    expect(scene).toContain("Reproduce the product EXACTLY");
    expect(scene).toContain("no borders, bands, frames, split panels or letterboxing");
    expect(scene).toContain("No text");
    expect(scene).toContain("The brand asked for: No people's faces.");
  });

  it("never asks for empty space for text, which makes models letterbox", () => {
    for (const prompt of [scene, extendPrompt([])]) {
      expect(prompt).not.toMatch(/space for (the )?text|text will be added|leave room|calm and uncluttered/i);
    }
  });

  it("gives the planner fixed slots and real variant ids", () => {
    const products = [asPlan("lace-floral")];
    const prompt = buildPlanPrompt({
      brandName: "Loopy",
      kit: { voice: "Chatty.", valueProp: "Stops drops.", audience: "Women 22 to 40.", toneTags: ["playful"] },
      angle: "Holiday gifting",
      brief: "Gifts under $50.",
      products,
      slots: planSlots(products),
      rules: [],
    });
    expect(prompt).toContain("# Write exactly 3 ads, in this order:");
    expect(prompt).toContain("3. Product lace-floral, real-photo ad");
    expect(prompt).toContain(`- ${products[0].variants.find((v) => v.available)!.id}:`);
  });
});

describe("brand style", () => {
  it("picks the primary color, then accent, then the first non-neutral", () => {
    expect(pickButtonColor([{ role: "background", hex: "#ffffff" }, { role: "primary", hex: "#8fe8b3" }])).toBe("#8FE8B3");
    expect(pickButtonColor([{ role: "accent", hex: "#136F99" }, { role: "secondary", hex: "#1990C6" }])).toBe("#136F99");
    expect(pickButtonColor([{ role: "background", hex: "#FFFFFF" }, { role: "link", hex: "#E04F39" }])).toBe("#E04F39");
    expect(pickButtonColor([])).toBe("#111111");
  });
  it("picks the heading font, else the first", () => {
    expect(pickHeadlineFont([{ family: "Roboto", role: "body" }, { family: "Exo2", role: "heading" }])).toBe("Exo2");
    expect(pickHeadlineFont([{ family: "Geograph", role: "body" }])).toBe("Geograph");
    expect(pickHeadlineFont([])).toBeNull();
  });
  it("shrinks long headlines so they stay within two lines", () => {
    expect(headlineSize("Romance you can hold")).toBeGreaterThan(headlineSize("The coziest gift under the tree"));
  });
});
