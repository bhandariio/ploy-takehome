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
      "true only if the marketer signals the preference is general and should apply to all future ads for this brand " +
        '("always", "never", "from now on", "in general", or talking about the brand or its ads as a whole). ' +
        "false for a request to change this one ad, even if its wording could apply to any ad. When unsure, false.",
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

export const CLASSIFY_SYSTEM = `You sort a marketer's feedback on one ad. Decide whether it states a lasting brand preference (for every future ad) or only asks for a change to this ad, and turn it into instructions.
A preference is lasting only when the marketer signals that it is general: words like "always", "never", "from now on", "in general", "going forward", or talking about the brand or its ads as a whole ("our ads", "these ads all feel busy", "we don't use red").
A request to change this ad is one-off, even when its wording could apply to any ad ("make the room brighter", "warmer light", "less clutter"). When unsure, treat it as one-off: a wrong lasting rule changes every future ad, and the marketer can always add a rule themselves.
One piece of feedback can hold both a change to this ad and a lasting preference; then return both.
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
