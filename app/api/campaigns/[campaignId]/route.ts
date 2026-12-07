import { z } from "zod";
import { sweepStale } from "@/lib/campaigns/render";
import { getCampaignView } from "@/lib/campaigns/view";

/** The campaign's ads and their latest versions; the Ads tab polls this while ads render. */
export async function GET(_req: Request, ctx: RouteContext<"/api/campaigns/[campaignId]">) {
  const { campaignId } = await ctx.params;
  if (!z.uuid().safeParse(campaignId).success) return Response.json({ error: "Invalid campaign id" }, { status: 400 });

  // A render that never finished (after() is best-effort) becomes a retryable failure.
  await sweepStale(campaignId).catch((e: unknown) => console.error("[campaigns] sweep failed:", e));
  const view = await getCampaignView(campaignId);
  if (!view) return Response.json({ error: "Campaign not found" }, { status: 404 });
  return Response.json(view, { headers: { "Cache-Control": "no-store" } });
}
