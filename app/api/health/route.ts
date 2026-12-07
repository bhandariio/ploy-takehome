import { gateway } from "ai";
import { connection } from "next/server";
import { serverEnv } from "@/lib/env";
import { firecrawl } from "@/lib/firecrawl";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Public liveness check for every external service, using cheap authenticated
 * calls that cost no credits. The response only says pass/fail per service;
 * balances and error details go to the server log, never to the client.
 */
async function check(name: string, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    console.error(`[health] ${name} failed:`, e);
    return false;
  }
}

export async function GET() {
  await connection();

  const [env, aiGateway, supabase, firecrawlOk] = await Promise.all([
    check("env", async () => serverEnv()),
    check("aiGateway", () => gateway.getCredits()),
    check("supabase", async () => {
      const { error } = await supabaseAdmin().storage.listBuckets();
      if (error) throw error;
    }),
    check("firecrawl", () => firecrawl().getCreditUsage()),
  ]);

  const checks = { env, aiGateway, supabase, firecrawl: firecrawlOk };
  const ok = Object.values(checks).every(Boolean);
  return Response.json(
    { ok, checks },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
