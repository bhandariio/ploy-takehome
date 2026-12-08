/**
 * Image prompts. Wording here is load-bearing, learned from side-by-side tests:
 * - never mention empty space for text (models answer with letterboxing);
 *   legibility comes from gradients drawn in code instead;
 * - ask for exact reproduction of the product, naming its distinctive parts;
 * - no text in the image: headline and CTA are drawn in code.
 */

const NO_TEXT = "No text, captions, watermarks, UI or added logos anywhere in the image.";

export type ScenePromptInput = {
  brandName: string;
  productTitle: string;
  variantTitle: string | null;
  productType: string | null;
  scene: string;
  /** Short style cues from the brand kit (tone tags, audience). */
  brandCues: string;
  /** Lasting preferences from the user's feedback, applied to every image. */
  rules: string[];
  hasLifestyleReference: boolean;
  /** For a regenerated version: what to change from the previous image (from the user's feedback). */
  revision?: string | null;
};

export function scenePrompt(p: ScenePromptInput): string {
  const product = `the "${p.productTitle}"${p.productType ? ` ${p.productType.toLowerCase()}` : ""}${
    p.variantTitle ? ` (${p.variantTitle})` : ""
  }`;
  return [
    `Create a photorealistic vertical social media ad photo for ${p.brandName}.`,
    `Image 1 is the exact product: ${product}.${p.hasLifestyleReference ? " Image 2 shows how customers use it." : ""}`,
    `Scene: ${p.scene}`,
    ...(p.revision ? [`Change from the previous version: ${p.revision}`] : []),
    "Reproduce the product EXACTLY as in image 1: same print, colors, pattern scale, materials, shape and every attached detail. Do not redesign, simplify or recolor it.",
    // Sized and placed so the code-drawn headline (top) and button (bottom) never cover it.
    "The product is sharp and in focus, at a natural arm's length so it occupies roughly the middle third of the frame height, centered slightly below the middle of the frame. The photo fills the entire frame edge to edge: no borders, bands, frames, split panels or letterboxing. Natural soft out-of-focus scene above and below the product.",
    // The headline covers the top third: keep faces out of it.
    "If a person is in the shot, their head sits at or below the middle of the frame with generous headroom of ceiling, sky or wall above it; when the whole figure can't be framed that way, crop the person at the shoulders and show them from the neck down.",
    `Brand feel: ${p.brandCues}.`,
    ...(p.rules.length ? [`The brand asked for: ${p.rules.join("; ")}.`] : []),
    `Natural light, shallow depth of field, editorial lifestyle photography. ${NO_TEXT}`,
  ].join("\n");
}

export function extendPrompt(rules: string[], revision?: string | null): string {
  return [
    // The headline covers the top third: placing the photo low keeps faces out of it.
    "Extend this photo to a vertical 9:16 frame. The original photo sits in the lower part of the new frame, full width; add most of the new scene above it (more ceiling, sky or wall) and only a little below, so any person's head sits below the top third of the frame.",
    "Keep every part of the original photo exactly unchanged: people, hands, the product, lighting and colors.",
    "The added areas are calm, natural continuations of the background.",
    ...(revision ? [`For the added areas: ${revision}`] : []),
    ...(rules.length ? [`The brand asked for: ${rules.join("; ")}.`] : []),
    NO_TEXT,
  ].join("\n");
}

export type AdImagePromptInput = ScenePromptInput & { approach: "scene" | "photo" };

/** The prompt an ad version is rendered from, for either approach. */
export function adImagePrompt(p: AdImagePromptInput): string {
  return p.approach === "scene" ? scenePrompt(p) : extendPrompt(p.rules, p.revision);
}

/** Short style cues from the brand kit for image prompts: tone tags, then audience. */
export function brandCues(kit: { tone_tags: string[]; audience: string | null }): string {
  return [kit.tone_tags.slice(0, 4).join(", "), kit.audience].filter(Boolean).join("; for ");
}
