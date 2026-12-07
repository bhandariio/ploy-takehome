import { z } from "zod";
import type { ProductImage, ProductVariant } from "@/lib/catalog";
import { realPhoto } from "@/lib/creative/references";

/**
 * Campaign planning: which product and approach each of the 3 ads uses (decided
 * in code), and the concept and copy for each (written by the copy model).
 */

export const ADS_PER_CAMPAIGN = 3;

export type Approach = "scene" | "photo";

export type PlanProduct = {
  id: string;
  title: string;
  productType: string | null;
  description: string | null;
  priceMinCents: number | null;
  currency: string | null;
  images: ProductImage[];
  variants: ProductVariant[];
};

export type Slot = { productId: string; approach: Approach };

/**
 * Spreads the ads across the chosen products and picks each one's approach:
 * 2 scenes + 1 real photo when a product has a lifestyle photo of its own,
 * otherwise 3 scenes. The real photo goes to the first product that has one.
 */
export function planSlots(products: PlanProduct[], count = ADS_PER_CAMPAIGN): Slot[] {
  if (products.length === 0) throw new Error("A campaign needs at least one product");
  const slots: Slot[] = Array.from({ length: count }, (_, i) => ({
    productId: products[i % products.length].id,
    approach: "scene" as const,
  }));
  const withPhoto = slots.findIndex((s) => realPhoto(products.find((p) => p.id === s.productId)!) !== null);
  if (withPhoto >= 0) {
    slots[withPhoto] = { ...slots[withPhoto], approach: "photo" };
    // Keep the real photo last, so the first ads people see are the scenes.
    slots.push(slots.splice(withPhoto, 1)[0]);
  }
  return slots;
}

export const conceptSchema = z.object({
  hook: z.string().describe("The idea of this ad in one short sentence (why someone stops scrolling)."),
  // Target lengths live in the descriptions; the hard limits are generous on
  // purpose, so one character over never fails a whole campaign (the layout
  // shrinks long headlines).
  headline: z
    .string()
    .max(70)
    .describe("On-image headline, aim for 20 to 36 characters, never over 40. In the brand's voice. No price, no brand name, no emoji."),
  cta: z.string().max(30).describe('Button text, aim for 2 or 3 words and at most 18 characters, e.g. "Shop the drop". No price.'),
  scene: z
    .string()
    .describe(
      "For scene ads: where the product is and who holds or uses it, lighting and mood, in one or two sentences. " +
        "For real-photo ads: one sentence on what the photo should feel like when extended.",
    ),
  variantId: z.string().nullable().describe("Id of the variant to feature, from the product's variant list, or null."),
});

export const planSchema = z.object({ ads: z.array(conceptSchema) });
export type Concept = z.infer<typeof conceptSchema>;

export type PlanInput = {
  brandName: string;
  kit: { voice: string; valueProp: string; audience: string; toneTags: string[] };
  angle: string;
  brief: string;
  products: PlanProduct[];
  slots: Slot[];
  rules: string[];
};

export const PLAN_SYSTEM = `You are a senior performance-marketing creative writing portrait (9:16) social ads for an online store.
Each ad shows a real product photo or a photo-real scene with the real product, a short headline and a button.
Write like the brand, for its audience. Headlines are specific and concrete (a benefit, a moment, a feeling), never generic ("Shop our collection") and never clickbait.
Make the ads in a campaign different from each other: different hooks and scenes, same angle.`;

function money(cents: number | null, currency: string | null): string {
  return cents === null ? "?" : `${(cents / 100).toFixed(2)} ${currency ?? ""}`.trim();
}

export function buildPlanPrompt(p: PlanInput): string {
  const productBlock = (product: PlanProduct) => {
    const variants = product.variants
      .filter((v) => v.available)
      .slice(0, 12)
      .map((v) => `    - ${v.id}: ${v.title}${v.compare_at_cents ? ` (on sale from ${money(v.compare_at_cents, product.currency)})` : ""}`)
      .join("\n");
    return [
      `- Product ${product.id}: ${product.title}${product.productType ? ` (${product.productType})` : ""}, from ${money(product.priceMinCents, product.currency)}`,
      product.description ? `  ${product.description.slice(0, 400).replace(/\s+/g, " ")}` : null,
      variants ? `  Variants in stock:\n${variants}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  };

  return [
    `# Brand: ${p.brandName}`,
    `Voice: ${p.kit.voice}`,
    `Value proposition: ${p.kit.valueProp}`,
    `Audience: ${p.kit.audience}`,
    `Tone: ${p.kit.toneTags.join(", ")}`,
    ...(p.rules.length ? ["", "# Lasting preferences from the marketer (always follow)", ...p.rules.map((r) => `- ${r}`)] : []),
    "",
    `# Campaign angle: ${p.angle}`,
    `Brief: ${p.brief}`,
    "",
    "# Products",
    ...p.products.map(productBlock),
    "",
    `# Write exactly ${p.slots.length} ads, in this order:`,
    ...p.slots.map(
      (s, i) =>
        `${i + 1}. Product ${s.productId}, ${
          s.approach === "scene"
            ? "scene ad (a new photo-real scene with the real product, held or in use)"
            : "real-photo ad (the store's own lifestyle photo, extended to 9:16; write the scene field as the mood only)"
        }`,
    ),
    "",
    "For variantId, prefer an in-stock variant a typical customer would buy (for phone cases, a current popular model).",
  ].join("\n");
}

/** Model output -> exactly one concept per slot (extra ads dropped; missing ones are an error). */
export function matchConcepts(slots: Slot[], concepts: Concept[]): Concept[] {
  if (concepts.length < slots.length) throw new Error(`Planner returned ${concepts.length} ads, expected ${slots.length}`);
  return concepts.slice(0, slots.length).map((c) => ({ ...c, headline: c.headline.trim(), cta: c.cta.trim() }));
}
