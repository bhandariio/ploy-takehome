import { gateway } from "ai";
import { connection } from "next/server";
import { serverEnv } from "@/lib/env";
import { firecrawl } from "@/lib/firecrawl";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Check = { ok: true; detail?: unknown } | { ok: false; error: string };

async function check(fn: () => Promise<unknown>): Promise<Check> {
  try {
    return { ok: true, detail: await fn() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Verifies every external service with a cheap authenticated call that costs
 * no credits. Hit /api/health locally and after each Vercel deploy.
 */
export async function GET() {
  await connection();

  const env = await check(async () => {
    serverEnv();
    return "valid";
  });

  const [aiGateway, supabase, firecrawlCheck] = await Promise.all([
    check(async () => {
      const { balance } = await gateway.getCredits();
      return { balance };
    }),
    check(async () => {
      const { data, error } = await supabaseAdmin().storage.listBuckets();
      if (error) throw error;
      return { buckets: data.map((b) => b.name) };
    }),
    check(async () => {
      const { remainingCredits } = await firecrawl().getCreditUsage();
      return { remainingCredits };
    }),
  ]);

  const checks = { env, aiGateway, supabase, firecrawl: firecrawlCheck };
  const ok = Object.values(checks).every((c) => c.ok);
  return Response.json({ ok, checks }, { status: ok ? 200 : 503 });
}
