import { z } from "zod";

/**
 * Feedback -> brand memory. Pure: schema and prompt for the classify model.
 *
 * One piece of feedback can carry two things: a lasting preference for every
 * future ad ("less busy backgrounds") and a change to this one ad ("make the
 * hand smaller"). Only the lasting part becomes a memory rule.
 */

export const classificationSchema = z.object({
  lasting: z
    .boolean()
    .describe(
      "true if the feedback states a preference that should apply to all future ads for this brand " +
        "(style, backgrounds, mood, framing, wording habits). false if it is only about this one ad.",
    ),
  rule: z
    .string()
    .nullable()
    .describe(
      "If lasting and not already covered by an existing rule: the preference as one short instruction for future ads, " +
        'under 100 characters, e.g. "Keep backgrounds simple and uncluttered." Otherwise null.',
    ),
  imageChange: z
    .string()
    .nullable()
    .describe(
      "What to change in this ad's picture, as a direct instruction to an image model " +
        '(e.g. "Make the background plainer, with fewer props."). null if the feedback is not about the picture.',
    ),
});

export type Classification = z.infer<typeof classificationSchema>;

export const CLASSIFY_SYSTEM = `You sort a marketer's feedback on an ad. Decide whether it is a lasting brand preference or a one-off change to this ad, and turn it into instructions.
Treat general wording ("less busy backgrounds", "never show faces", "warmer light") as lasting. Treat feedback naming something specific to this ad ("the mug in this one", "this headline") as one-off.
Do not invent preferences the marketer did not express.`;

export type ClassifyContext = {
  feedback: string;
  ad: { productTitle: string; headline: string; approach: "scene" | "photo" };
  existingRules: string[];
};

export function buildClassifyPrompt(c: ClassifyContext): string {
  return [
    `Ad: ${c.ad.approach === "scene" ? "a generated scene" : "the store's own photo, extended"} featuring "${c.ad.productTitle}", headline "${c.ad.headline}".`,
    c.existingRules.length
      ? `Existing brand rules (do not repeat one of these as a new rule):\n${c.existingRules.map((r) => `- ${r}`).join("\n")}`
      : "No brand rules yet.",
    `Feedback: ${c.feedback}`,
  ].join("\n\n");
}

/** Normalizes the model's rule: trimmed, capped, null when empty or not lasting. */
export function ruleFrom(c: Classification): string | null {
  if (!c.lasting || !c.rule) return null;
  const rule = c.rule.trim().replace(/\s+/g, " ");
  if (!rule) return null;
  return rule.length > 200 ? `${rule.slice(0, 199)}…` : rule;
}
