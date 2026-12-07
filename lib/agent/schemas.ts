import { z } from "zod";

/**
 * Tool input/output shapes shared by the agent (server) and the chat UI
 * (browser). Pure: no server imports, so client components can use them.
 */

export const RESEARCH_STEPS = [
  { id: "catalog", label: "Reading the product catalog" },
  { id: "site", label: "Scanning the homepage" },
  { id: "kit", label: "Writing the brand kit" },
] as const;

export type ResearchStepId = (typeof RESEARCH_STEPS)[number]["id"];
export type StepStatus = "pending" | "running" | "done" | "failed";

export type ResearchStepState = { id: ResearchStepId; status: StepStatus; detail: string | null };

export type ResearchSummary = {
  brandName: string | null;
  productCount: number;
  onSaleCount: number;
  productTypes: string[];
  priceRange: string | null;
  kitId: string;
  kitVersion: number;
  warnings: string[];
};

/** researchStore output; streamed while running (preliminary), final when done or failed. */
export type ResearchToolOutput =
  | { status: "running"; steps: ResearchStepState[] }
  | { status: "done"; steps: ResearchStepState[]; summary: ResearchSummary; alreadyResearched: boolean }
  | { status: "failed"; steps: ResearchStepState[]; error: string };

export const reviewBrandKitInputSchema = z.object({
  // Optional only so chats saved before this field existed still validate.
  summary: z
    .string()
    .max(600)
    .optional()
    .describe(
      "Always include. Two or three sentences on what research found: what they sell, the price range, " +
        "and the brand's voice in your own words. Specific to this brand, no generic praise.",
    ),
  checkItems: z
    .array(z.string().max(200))
    .max(3)
    .describe(
      "Up to 3 specific things the user should double-check, each one short sentence " +
        '(e.g. "The logo looks like a holiday version (Santa hat)."). Empty if nothing stands out.',
    ),
});

export const reviewBrandKitOutputSchema = z.object({
  decision: z.enum(["confirmed", "edited"]),
  kitId: z.string(),
  kitVersion: z.number().int(),
  changes: z.array(z.object({ field: z.string(), summary: z.string() })),
});

export type ReviewBrandKitInput = z.infer<typeof reviewBrandKitInputSchema>;
export type ReviewBrandKitOutput = z.infer<typeof reviewBrandKitOutputSchema>;

export const pickAngleInputSchema = z.object({
  angles: z
    .array(
      z.object({
        title: z.string().max(48).describe("Short name for the angle, e.g. 'Holiday gifting'."),
        pitch: z.string().max(240).describe("One or two sentences: the idea and why it fits this brand and audience now."),
        productIds: z
          .array(z.string())
          .min(1)
          .max(3)
          .describe("1 to 3 product ids from listProducts that fit this angle, best first."),
      }),
    )
    .min(2)
    .max(3),
});

export const pickAngleOutputSchema = z.object({
  title: z.string(),
  /** The angle's pitch, or the user's own wording if they rewrote it. */
  brief: z.string(),
  productIds: z.array(z.string()).min(1).max(3),
});

export type PickAngleInput = z.infer<typeof pickAngleInputSchema>;
export type PickAngleOutput = z.infer<typeof pickAngleOutputSchema>;

/** Tools that pause the agent until the user answers in the UI. */
export const PAUSE_TOOLS = ["reviewBrandKit", "pickAngle"] as const;
