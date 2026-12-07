import "server-only";
import { type InferUITools, type ToolSet, type UIMessage, tool } from "ai";
import { z } from "zod";
import {
  RESEARCH_STEPS,
  type ResearchStepState,
  type ResearchSummary,
  type ResearchToolOutput,
  reviewBrandKitInputSchema,
  reviewBrandKitOutputSchema,
} from "@/lib/agent/schemas";
import { type ResearchProgress, runResearch } from "@/lib/research";
import { getBrand } from "@/lib/research/brand";
import type { CatalogSummary } from "@/lib/research/kit-draft";
import type { BrandKit } from "@/lib/research/types";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";

type ToolContext = { brandId: string; db?: Db };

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

export function createTools({ brandId, db = supabaseAdmin() }: ToolContext) {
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
            run.wake?.();
          },
        })
          .then(
            ({ kit, warnings }) => (run.outcome = { ok: true, kit, warnings }),
            (error: unknown) => (run.outcome = { ok: false, error }),
          )
          .finally(() => run.wake?.());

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
          yield { status: "failed", steps, error: error instanceof Error ? error.message : String(error) };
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
  } satisfies ToolSet;
}

export type AgentTools = ReturnType<typeof createTools>;
export type AgentUIMessage = UIMessage<unknown, never, InferUITools<AgentTools>>;
