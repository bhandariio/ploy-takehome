import "server-only";
import { type Db, supabaseAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

/**
 * Every paid external call (model, crawl) runs inside runJob, which records
 * a `jobs` row: running -> succeeded | failed, with output, cost and timing.
 * If the row cannot be created the work does not run, so no call goes
 * unrecorded.
 */

export type JobKind = "crawl" | "product_sync" | "brand_research" | "ad_copy" | "ad_image" | "ad_render";

export type JobSpec = {
  brandId: string;
  campaignId?: string | null;
  adVersionId?: string | null;
  kind: JobKind;
  model?: string | null;
  input?: Json;
  /** 1 for the first try; retries pass the attempt number. */
  attempt?: number;
};

export type JobOutcome<T> = {
  result: T;
  /** What to keep on the job row (keep it small: ids, usage, not image bytes). */
  output?: Json;
  costUsd?: number | null;
  /** The model that actually served the call, if it differs from spec.model. */
  model?: string | null;
};

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

export async function runJob<T>(
  spec: JobSpec,
  work: (jobId: string) => Promise<JobOutcome<T>>,
  { db = supabaseAdmin() }: { db?: Db } = {},
): Promise<T> {
  const { data: job, error } = await db
    .from("jobs")
    .insert({
      brand_id: spec.brandId,
      campaign_id: spec.campaignId ?? null,
      ad_version_id: spec.adVersionId ?? null,
      kind: spec.kind,
      model: spec.model ?? null,
      input: spec.input ?? null,
      attempt: spec.attempt ?? 1,
      status: "running",
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;

  let outcome: JobOutcome<T>;
  try {
    outcome = await work(job.id);
  } catch (e) {
    const { error: updateError } = await db
      .from("jobs")
      .update({ status: "failed", error: errorMessage(e), finished_at: new Date().toISOString() })
      .eq("id", job.id);
    if (updateError) console.error(`[jobs] could not mark ${job.id} failed:`, updateError);
    throw e;
  }

  const { error: updateError } = await db
    .from("jobs")
    .update({
      status: "succeeded",
      output: outcome.output ?? null,
      cost_usd: outcome.costUsd ?? null,
      ...(outcome.model ? { model: outcome.model } : {}),
      finished_at: new Date().toISOString(),
    })
    .eq("id", job.id);
  // The work already succeeded (and was paid for); a bookkeeping failure must
  // not turn it into an error the caller would retry.
  if (updateError) console.error(`[jobs] could not mark ${job.id} succeeded:`, updateError);

  return outcome.result;
}
