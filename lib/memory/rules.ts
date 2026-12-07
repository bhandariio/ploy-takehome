import "server-only";
import { type LanguageModel, Output, generateText } from "ai";
import { gatewayCostUsd, gatewayGenerationId } from "@/lib/ai/cost";
import { models } from "@/lib/ai/models";
import { runJob } from "@/lib/jobs";
import {
  CLASSIFY_SYSTEM,
  type ClassifyContext,
  buildClassifyPrompt,
  classificationSchema,
  ruleFrom,
} from "@/lib/memory/classify-prompt";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

/** Brand memory: lasting preferences applied to every new ad generation. */

export type MemoryRule = { id: string; rule: string; active: boolean; sourceFeedbackId: string | null; createdAt: string };

type Deps = { db?: Db };

export async function activeRules(brandId: string, { db = supabaseAdmin() }: Deps = {}) {
  const { data, error } = await db
    .from("brand_memory")
    .select("id, rule")
    .eq("brand_id", brandId)
    .eq("active", true)
    .order("created_at");
  if (error) throw error;
  return data;
}

export async function listRules(brandId: string, { db = supabaseAdmin() }: Deps = {}): Promise<MemoryRule[]> {
  const { data, error } = await db
    .from("brand_memory")
    .select("id, rule, active, source_feedback_id, created_at")
    .eq("brand_id", brandId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    rule: r.rule,
    active: r.active,
    sourceFeedbackId: r.source_feedback_id,
    createdAt: r.created_at,
  }));
}

const cleanRule = (rule: string) => {
  const text = rule.trim().replace(/\s+/g, " ");
  if (!text) throw new Error("A rule can't be empty.");
  if (text.length > 200) throw new Error("Keep rules under 200 characters.");
  return text;
};

export async function addRule(brandId: string, rule: string, { db = supabaseAdmin() }: Deps = {}) {
  const { data, error } = await db.from("brand_memory").insert({ brand_id: brandId, rule: cleanRule(rule) }).select("id").single();
  if (error) throw error;
  return data.id;
}

/** Updates a rule of this brand; scoped by brand so an id from elsewhere changes nothing. */
export async function updateRule(
  brandId: string,
  ruleId: string,
  changes: { rule?: string; active?: boolean },
  { db = supabaseAdmin() }: Deps = {},
) {
  const { data, error } = await db
    .from("brand_memory")
    .update({ ...(changes.rule !== undefined && { rule: cleanRule(changes.rule) }), ...(changes.active !== undefined && { active: changes.active }) })
    .eq("id", ruleId)
    .eq("brand_id", brandId)
    .select("id");
  if (error) throw error;
  if (data.length === 0) throw new Error("Rule not found.");
}

export async function deleteRule(brandId: string, ruleId: string, { db = supabaseAdmin() }: Deps = {}) {
  const { error } = await db.from("brand_memory").delete().eq("id", ruleId).eq("brand_id", brandId);
  if (error) throw error;
}

export type FeedbackOutcome = {
  /** The rule saved to memory, if the feedback held a lasting preference. */
  rule: { id: string; text: string } | null;
  /** What to change in this ad's image, if anything. */
  imageChange: string | null;
};

/**
 * Classifies one piece of saved feedback (feedback_classify job) and stores
 * a lasting preference as a memory rule linked to that feedback.
 */
export async function learnFromFeedback(
  input: { brandId: string; campaignId: string | null; adVersionId: string | null; feedbackId: string } & Omit<
    ClassifyContext,
    "existingRules"
  >,
  { db = supabaseAdmin(), model }: Deps & { model?: LanguageModel } = {},
): Promise<FeedbackOutcome> {
  const existing = await activeRules(input.brandId, { db });
  const classifyModel = model ?? models.classify;

  const classification = await runJob(
    {
      brandId: input.brandId,
      campaignId: input.campaignId,
      adVersionId: input.adVersionId,
      kind: "feedback_classify",
      model: typeof classifyModel === "string" ? classifyModel : classifyModel.modelId,
      input: { feedback_id: input.feedbackId, feedback: input.feedback },
    },
    async () => {
      const result = await generateText({
        model: classifyModel,
        system: CLASSIFY_SYSTEM,
        prompt: buildClassifyPrompt({ ...input, existingRules: existing.map((r) => r.rule) }),
        output: Output.object({ schema: classificationSchema }),
      });
      return {
        result: result.output,
        output: { ...result.output, generation_id: gatewayGenerationId(result.providerMetadata as never) } as Json,
        costUsd: gatewayCostUsd(result.providerMetadata as never),
        model: result.response.modelId,
      };
    },
    { db },
  );

  const text = ruleFrom(classification);
  let rule: FeedbackOutcome["rule"] = null;
  if (text && !existing.some((r) => r.rule.toLowerCase() === text.toLowerCase())) {
    const { data, error } = await db
      .from("brand_memory")
      .insert({ brand_id: input.brandId, rule: text, source_feedback_id: input.feedbackId })
      .select("id")
      .single();
    if (error) throw error;
    rule = { id: data.id, text };
  }
  return { rule, imageChange: classification.imageChange?.trim() || null };
}
