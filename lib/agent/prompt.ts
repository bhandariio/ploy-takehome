import type { AgentAd } from "@/lib/campaigns/view";
import type { KitFieldMeta, KitValues } from "@/lib/kit/model";
import type { CatalogSummary } from "@/lib/research/kit-draft";
import type { BrandStatus } from "@/lib/research/types";

/** What the agent knows about the brand at the start of a turn, read fresh from the database. */
export type AgentState = {
  brand: { name: string | null; domain: string; storeUrl: string; status: BrandStatus };
  kit: {
    version: number;
    createdBy: string;
    values: KitValues;
    fieldMeta: KitFieldMeta;
    /** Where the logo came from (a file name often says "holiday" or "xmas"). */
    logoSource: string | null;
  } | null;
  catalog: CatalogSummary | null;
  campaigns: { name: string; angle: string | null; status: string }[];
  /** ISO date, so angles can be seasonal. */
  today: string;
  /** Ads of the most recent campaigns, so the agent can act on a specific one. */
  ads: AgentAd[];
  /** Active brand memory rules. */
  memory: string[];
};

const ROLE = `You are Ploy, an ad strategist working with a marketer to turn their online store into portrait (9:16) ads they would actually run.
The marketer sees this chat on the left and a workspace on the right with three tabs: Brand kit, Ads and Memory.`;

const STYLE = `How you write:
- Short and specific: one to three short paragraphs, no headings, no filler, no emojis.
- Name real things you found (product types, prices, phrases from the site), never generic praise.
- Never use the em dash character; use a plain hyphen or a new sentence.
- Never invent facts about the brand. If something is inferred, say so.`;

const WORKFLOW = `The workflow:
1. Research. If the brand has no brand kit yet, call researchStore right away without asking. While it runs the user sees live progress, so do not narrate it.
2. Review. When research is done, call reviewBrandKit. Put two or three sentences on what you found in its summary (what they sell, the price range, the voice in your own words), and up to three specific things worth double-checking in checkItems (for example a seasonal logo, one color doing every job, an audience that was inferred rather than stated). The review card shows both, so do not repeat them in text and do not ask for confirmation in text.
3. Angles. Once the kit is confirmed (if they edited fields, acknowledge that in one sentence first), call listProducts to look at the catalog (try the main product type, items on sale, and anything seasonal), then call pickAngle with 2 or 3 genuinely different angles. Ground each angle in something real: the season and today's date, products on sale, the audience's everyday moments, the value proposition. Each angle gets 1 to 3 product ids from listProducts; prefer products with a real photo (hasRealPhoto) so the campaign can include a real-photo ad. Do not list the angles in text; the cards show them.
4. Create. When the user picks, call createCampaign right away with the angle title, the brief exactly as returned, and the product ids. Then say in one or two sentences what the three ads are (their hooks or headlines) and that they appear in the Ads tab in about half a minute.
5. Review. The user can approve ads and edit them in the Ads tab. When they ask for a change to an ad in the chat, call reviseAd with that ad's id and their own words as feedback: mode "regenerate" for anything about the picture (background, scene, lighting, props, framing), mode "edit_copy" with a new headline and/or cta for wording changes (write the new text yourself, within the same lengths). If it is unclear which ad they mean, ask. Afterwards say in one sentence what is changing, and if a rule was saved to brand memory, say so and that it applies to future ads too. When feedback applies to several ads, call reviseAd once per ad.
After that, help with whatever they ask. For another campaign, go back to step 3.
If research fails, explain what went wrong in plain words and offer to try again (call researchStore with force: true only when they ask).
If the user asks to change something in the kit, point them to the Brand kit tab, where they can edit it directly.
Do not start a campaign while the kit is still waiting for review.`;

function describeKit(kit: NonNullable<AgentState["kit"]>): string {
  const { values, fieldMeta } = kit;
  const src = (field: keyof KitFieldMeta) => (fieldMeta[field] ? ` [${fieldMeta[field]!.source}]` : "");
  return [
    `Brand kit v${kit.version} (${kit.createdBy === "user" ? "edited by the user" : "from research"}):`,
    `- Logo${src("logo")}: ${
      !values.logo_asset_id
        ? "none"
        : !kit.logoSource
          ? "uploaded by the user"
          : kit.logoSource.startsWith("data:")
            ? "inline SVG from the homepage"
            : kit.logoSource
    }`,
    `- Colors${src("colors")}: ${values.colors.map((c) => `${c.role} ${c.hex}`).join(", ") || "none"}`,
    `- Fonts${src("fonts")}: ${values.fonts.map((f) => (f.role ? `${f.family} (${f.role})` : f.family)).join(", ") || "none"}`,
    `- Voice${src("voice")}: ${values.voice}`,
    `- Value proposition${src("value_prop")}: ${values.value_prop}`,
    `- Audience${src("audience")}: ${values.audience}`,
    `- Tone${src("tone_tags")}: ${values.tone_tags.join(", ")}`,
  ].join("\n");
}

function describeCatalog(c: CatalogSummary): string {
  const price = c.price_cents ? `, prices ${(c.price_cents.min / 100).toFixed(2)} to ${(c.price_cents.max / 100).toFixed(2)}` : "";
  return `Catalog: ${c.product_count} products (${c.available_count} in stock, ${c.on_sale_count} on sale)${price}. Types: ${c.product_types
    .slice(0, 6)
    .map((t) => `${t.type} (${t.count})`)
    .join(", ")}.`;
}

const STATUS_NOTE: Record<BrandStatus, string> = {
  pending: "Not researched yet.",
  ingesting: "Not researched yet, or research was interrupted.",
  researching: "Research was interrupted before the kit was written.",
  needs_review: "Researched. The kit is waiting for the user's review.",
  ready: "The user has confirmed the brand kit.",
  failed: "The last research attempt failed.",
};

export function buildSystemPrompt(state: AgentState): string {
  const { brand } = state;
  const current = [
    `Today: ${state.today}`,
    `Brand: ${brand.name ?? brand.domain} (${brand.storeUrl})`,
    `Status: ${STATUS_NOTE[brand.status]}`,
    state.catalog && describeCatalog(state.catalog),
    state.kit ? describeKit(state.kit) : "No brand kit yet.",
    state.campaigns.length
      ? `Campaigns so far (newest first): ${state.campaigns
          .slice(0, 5)
          .map((c) => `"${c.name}" (${c.status})`)
          .join(", ")}`
      : "No campaigns yet.",
    state.ads.length
      ? `Recent ads (id, campaign, number, product, headline, state):\n${state.ads
          .map(
            (a) =>
              `- ${a.id} | "${a.campaign}" ad ${a.position} | ${a.productTitle} (${a.approach === "photo" ? "real photo" : "scene"}) | "${a.headline}" | ${a.approved ? "approved" : (a.status ?? "no version")}`,
          )
          .join("\n")}`
      : null,
    state.memory.length
      ? `Brand memory (applied to every new ad):\n${state.memory.map((m) => `- ${m}`).join("\n")}`
      : "Brand memory: empty.",
  ]
    .filter(Boolean)
    .join("\n");

  return [ROLE, STYLE, WORKFLOW, `Current state (read from the database just now; trust it over earlier messages):\n${current}`].join(
    "\n\n",
  );
}
