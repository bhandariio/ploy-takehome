/**
 * Every model the app calls, by role. AI Gateway model ids ("creator/model").
 * Change a model here and nowhere else. Check availability with
 * `gateway.getAvailableModels()`.
 */
export const models = {
  /** Chat agent: tool calling and conversation, latency-sensitive. */
  chat: "anthropic/claude-sonnet-5.5",
  /** Brand research: turns crawl output into a brand kit. */
  research: "anthropic/claude-opus-5.5",
  /** Ad concepts and copy. */
  copy: "anthropic/claude-opus-5.5",
  /** Small, fast classification (feedback -> memory rules). */
  classify: "anthropic/claude-haiku-5.5",
  /**
   * Scene ads: places the real product (reference photos) into a generated
   * scene. Chosen over Gemini in a side-by-side on Loopy cases: equal or
   * better product fidelity, product-forward framing, ~6x cheaper, ~2x faster.
   */
  image: "openai/gpt-image-2",
  /**
   * Real-photo ads: extends the store's own lifestyle photo to 9:16. Gemini
   * outputs 9:16 natively and keeps the original photo intact.
   */
  imageExtend: "google/gemini-3-pro-image",
} as const;

export type ModelRole = keyof typeof models;

/** Largest portrait size gpt-image-2 renders natively (2:3); ads are cropped/composed to 9:16. */
export const IMAGE_SIZE = "1024x1536" as const;
