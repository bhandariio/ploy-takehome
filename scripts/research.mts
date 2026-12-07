/**
 * Runs brand research end to end against the database in .env.local.
 *
 *   npm run research -- loopycases.com
 */
import { existsSync } from "node:fs";
import { researchBrand } from "@/lib/research";
import { publicAssetUrl } from "@/lib/adapters/storage";
import { supabaseAdmin } from "@/lib/supabase/admin";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const url = process.argv[2];
if (!url) {
  console.error("Usage: npm run research -- <store url>");
  process.exit(1);
}

const started = Date.now();
const { brand, ingest, kit, warnings } = await researchBrand(url);
const seconds = ((Date.now() - started) / 1000).toFixed(1);

const db = supabaseAdmin();
const [{ data: jobs }, { data: logo }] = await Promise.all([
  db
    .from("jobs")
    .select("kind, status, model, cost_usd, output, started_at, finished_at")
    .eq("brand_id", brand.id)
    .gte("created_at", new Date(started).toISOString())
    .order("created_at"),
  kit.logo_asset_id
    ? db.from("assets").select("storage_path, width, height").eq("id", kit.logo_asset_id).single()
    : Promise.resolve({ data: null }),
]);

const meta = kit.field_meta as Record<string, { source: string; evidence: string | null }>;
const label = (field: string) => (meta[field] ? `[${meta[field].source}]` : "[missing]");
const evidence = (field: string) => (meta[field]?.evidence ? `\n      evidence: ${meta[field].evidence}` : "");

console.log(`
Brand     ${brand.name} (${brand.domain})  id ${brand.id}
Status    ${brand.status}
Products  ${ingest.fetched} fetched: ${ingest.created} new, ${ingest.updated} updated, ${ingest.archived} archived, ${ingest.skipped} skipped

Kit v${kit.version}  id ${kit.id}
  logo        ${label("logo")} ${logo ? `${publicAssetUrl(logo.storage_path)} (${logo.width}x${logo.height})` : "none"}
  colors      ${label("colors")} ${(kit.colors as { role: string; hex: string }[]).map((c) => `${c.role} ${c.hex}`).join(", ")}
  fonts       ${label("fonts")} ${(kit.fonts as { family: string; role: string | null }[]).map((f) => `${f.family}${f.role ? ` (${f.role})` : ""}`).join(", ")}
  voice       ${label("voice")} ${kit.voice}${evidence("voice")}
  value_prop  ${label("value_prop")} ${kit.value_prop}${evidence("value_prop")}
  audience    ${label("audience")} ${kit.audience}${evidence("audience")}
  tone_tags   ${label("tone_tags")} ${kit.tone_tags.join(", ")}${evidence("tone_tags")}

Jobs
${(jobs ?? [])
  .map((j) => {
    const ms = j.started_at && j.finished_at ? new Date(j.finished_at).getTime() - new Date(j.started_at).getTime() : null;
    const credits = (j.output as { credits_used?: number } | null)?.credits_used;
    const cost = j.cost_usd !== null ? `$${j.cost_usd.toFixed(4)}` : credits ? `${credits} credit(s)` : "-";
    return `  ${j.kind.padEnd(15)} ${j.status.padEnd(10)} ${(j.model ?? "").padEnd(34)} ${cost.padEnd(12)} ${ms !== null ? `${(ms / 1000).toFixed(1)}s` : ""}`;
  })
  .join("\n")}
${warnings.length ? `\nWarnings\n${warnings.map((w) => `  - ${w}`).join("\n")}\n` : ""}
Done in ${seconds}s`);
