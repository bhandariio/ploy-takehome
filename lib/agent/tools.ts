import "server-only";
import { errorMessage } from "@/lib/errors";
import { type InferUITools, type ToolSet, type UIMessage, tool } from "ai";
import { z } from "zod";
import {
  RESEARCH_STEPS,
  type ResearchStepState,
  type ResearchSummary,
  type ResearchToolOutput,
  pickAngleInputSchema,
  pickAngleOutputSchema,
  reviewBrandKitInputSchema,
  reviewBrandKitOutputSchema,
} from "@/lib/agent/schemas";
import { createCampaign } from "@/lib/campaigns/create";
import { searchProducts } from "@/lib/campaigns/products";
import { startRendersAfterResponse } from "@/lib/campaigns/render";
import { reviseAd } from "@/lib/campaigns/revise";
import { type ResearchProgress, runResearch } from "@/lib/research";
import { getBrand } from "@/lib/research/brand";
import type { CatalogSummary } from "@/lib/research/kit-draft";
import type { BrandKit } from "@/lib/research/types";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";

type ToolContext = {
  brandId: string;
  chatId?: string;
  db?: Db;
  /** Called when a tool changed the brand row (status, kit, logo), so cached views of it expire. */
  onBrandChanged?: () => void;
};

function formatMoney(cents: number, currency: string | null): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency ?? "USD" }).format(cents / 100);
}

/** Built from what research stored on the kit, so a finished brand needs no new queries. */
export function summarizeResearch(kit: BrandKit, brandName: string | null, warnings: string[]): ResearchSummary {
  const raw = (kit.research_raw ?? {}) as { catalog?: CatalogSummary; shop?: { currency?: string | null } };
  const catalog = raw.catalog;
  const currency = raw.shop?.currency ?? null;
  return {
    brandName,
    productCount: catalog?.product_count ?? 0,
    onSaleCount: catalog?.on_sale_count ?? 0,
    productTypes: (catalog?.product_types ?? []).slice(0, 4).map((t) => t.type),
    priceRange: catalog?.price_cents
      ? `${formatMoney(catalog.price_cents.min, currency)} to ${formatMoney(catalog.price_cents.max, currency)}`
      : null,
    kitId: kit.id,
    kitVersion: kit.version,
    warnings,
  };
}

const initialSteps = (): ResearchStepState[] => RESEARCH_STEPS.map((s) => ({ id: s.id, status: "pending", detail: null }));

function applyProgress(steps: ResearchStepState[], event: ResearchProgress): ResearchStepState[] {
  return steps.map((s) =>
    s.id === event.step ? { ...s, status: event.status, detail: "detail" in event ? event.detail : null } : s,
  );
}

export function createTools({ brandId, chatId, db = supabaseAdmin(), onBrandChanged = () => {} }: ToolContext) {
  return {
    researchStore: tool({
      description:
        "Research the brand's store: sync the full product catalog, scan the homepage, and write brand kit v1 " +
        "(logo, colors, fonts, voice, value proposition, audience, tone). Takes about 20 to 40 seconds. " +
        "If the brand already has a kit, returns it without researching again unless `force` is true.",
      inputSchema: z.object({
        force: z.boolean().optional().describe("Research again even if a kit exists. Only when the user asks."),
      }),
      async *execute({ force }): AsyncGenerator<ResearchToolOutput> {
        const brand = await getBrand(brandId, { db });

        if (!force && brand.current_kit_id && (brand.status === "needs_review" || brand.status === "ready")) {
          const { data: kit, error } = await db.from("brand_kits").select("*").eq("id", brand.current_kit_id).single();
          if (error) throw error;
          yield {
            status: "done",
            alreadyResearched: true,
            steps: RESEARCH_STEPS.map((s) => ({ id: s.id, status: "done", detail: null })),
            summary: summarizeResearch(kit, brand.name, []),
          };
          return;
        }

        // Research reports progress through a callback; this generator turns
        // each event into a streamed (preliminary) tool output.
        let steps = initialSteps();
        const events: ResearchProgress[] = [];
        const run: {
          wake: (() => void) | null;
          outcome: { ok: true; kit: BrandKit; warnings: string[] } | { ok: false; error: unknown } | null;
        } = { wake: null, outcome: null };

        runResearch(brand, {
          db,
          onProgress: (event) => {
            events.push(event);
            onBrandChanged(); // steps move the brand's status
            run.wake?.();
          },
        })
          .then(
            ({ kit, warnings }) => (run.outcome = { ok: true, kit, warnings }),
            (error: unknown) => (run.outcome = { ok: false, error }),
          )
          .finally(() => {
            onBrandChanged(); // needs_review with a kit and logo, or failed
            run.wake?.();
          });

        yield { status: "running", steps };
        for (;;) {
          while (events.length > 0) {
            steps = applyProgress(steps, events.shift()!);
            yield { status: "running", steps };
          }
          if (run.outcome) break;
          await new Promise<void>((resolve) => (run.wake = resolve));
          run.wake = null;
        }

        const result = run.outcome as NonNullable<typeof run.outcome>; // the loop only exits once it is set
        if (!result.ok) {
          const error = result.error;
          yield { status: "failed", steps, error: errorMessage(error) };
          return;
        }
        const fresh = await getBrand(brandId, { db });
        yield {
          status: "done",
          alreadyResearched: false,
          steps,
          summary: summarizeResearch(result.kit, fresh.name, result.warnings),
        };
      },
    }),

    reviewBrandKit: tool({
      description:
        "Pause and ask the user to review the brand kit in the workspace (they can edit any field and replace the logo). " +
        "Shows a review card in the chat. Returns whether they confirmed it as-is or edited it, with the changes.",
      inputSchema: reviewBrandKitInputSchema,
      outputSchema: reviewBrandKitOutputSchema,
      // No execute: the agent stops here until the user answers in the UI.
    }),

    listProducts: tool({
      description:
        "Browse the store's in-stock catalog to choose products for a campaign. Returns ids, titles, types, prices, " +
        "sale status and whether each product has a real lifestyle photo (needed for the real-photo ad).",
      inputSchema: z.object({
        query: z.string().optional().describe("Words in the product title, e.g. 'floral' or 'tartan'."),
        productType: z.string().optional().describe("Exact product type from the catalog summary, e.g. 'cases'."),
        onSale: z.boolean().optional().describe("Only products on sale (true) or full price (false)."),
        limit: z.number().int().min(1).max(40).optional(),
      }),
      execute: (filters) => searchProducts(brandId, filters, { db }),
    }),

    pickAngle: tool({
      description:
        "Pause and let the user choose a campaign angle. Propose 2 or 3 distinct angles, each with 1 to 3 products " +
        "(ids from listProducts). Shows angle cards with product photos; the user picks one and may rewrite it. " +
        "Returns the chosen angle, the brief to use and the product ids.",
      inputSchema: pickAngleInputSchema,
      outputSchema: pickAngleOutputSchema,
      // No execute: the agent stops here until the user picks.
    }),

    reviseAd: tool({
      description:
        "Make a new version of one ad from the user's feedback. mode 'regenerate' renders a new picture (background, " +
        "scene, lighting, props, framing); mode 'edit_copy' keeps the picture and redraws the text with a new headline " +
        "and/or cta. Pass the user's own words as feedback: lasting preferences in it are saved to brand memory " +
        "automatically and applied to future ads. Renders in the background (about 20 seconds).",
      inputSchema: z.object({
        adId: z.string().describe("The ad's id from the recent ads list."),
        mode: z.enum(["regenerate", "edit_copy"]),
        feedback: z.string().max(1000).describe("The user's feedback, in their own words."),
        headline: z.string().max(70).optional().describe("edit_copy only: the new headline (aim for 20 to 36 characters)."),
        cta: z.string().max(30).optional().describe("edit_copy only: the new button text (2 or 3 words)."),
      }),
      execute: (input) => reviseAd({ ...input, brandId, source: "chat" }, { db, startRenders: startRendersAfterResponse }),
    }),

    createCampaign: tool({
      description:
        "Create the campaign from the picked angle: plans 3 portrait ads (2 scene ads + 1 real-photo ad when a product " +
        "has a lifestyle photo), saves them and starts rendering in the background (about 30 seconds). " +
        "Returns the ads with their headlines; the ads appear in the Ads tab as they finish.",
      inputSchema: z.object({
        name: z.string().max(60).describe("Short campaign name, e.g. 'Holiday gifting'."),
        angle: z.string().describe("The picked angle's title."),
        brief: z.string().describe("The brief from pickAngle (the user's wording if they rewrote it)."),
        productIds: z.array(z.string()).min(1).max(3).describe("The product ids from pickAngle."),
      }),
      execute: (input) =>
        createCampaign({ brandId, chatId, ...input }, { db, startRenders: startRendersAfterResponse }),
    }),
  } satisfies ToolSet;
}

export type AgentTools = ReturnType<typeof createTools>;
export type AgentUIMessage = UIMessage<unknown, never, InferUITools<AgentTools>>;
