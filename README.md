# Ploy Ads

Turn an ecommerce store URL into 9:16 portrait ads: research the brand, generate ads around real product photos, and manage campaigns with feedback, edits and approvals.

## How it works

1. **Paste a Shopify store.** Ploy checks the store (regular or headless) and opens a brand workspace: a chat with the agent on the left, the brand kit, ads and memory on the right.
2. **Research.** The agent syncs the catalog and scrapes the homepage, then drafts a brand kit (logo, colors, fonts, voice, value prop, audience, tone). Every field is labeled `From site` or `Inferred`, with the evidence on hover.
3. **Pause 1: review the kit.** Edit anything in the Brand kit tab, then confirm. Each confirmation is a new kit version.
4. **Pause 2: pick an angle.** The agent proposes campaign angles with the products for each; pick one and optionally adjust the brief.
5. **Generate.** Three 9:16 ads: two generated scenes with the real product, and one of the store's own photos extended to 9:16. Text, price and button are drawn in code in the brand's font and color, so they are always spelled right.
6. **Review.** Approve an ad, edit its text (same picture, new version), or ask for a new picture in your own words, from the ad or in the chat. Every change is a new immutable version.
7. **Memory.** Lasting preferences in feedback ("less busy backgrounds from now on") become brand memory rules, applied to every later generation. Rules can be added, edited, turned off or deleted in the Memory tab.

## Stack

| Layer | Choice | Where |
| --- | --- | --- |
| App | Next.js 16 (App Router), React 19, Tailwind 4 | `app/` |
| UI | shadcn/ui (Radix, Nova preset) + AI Elements | `components/ui`, `components/ai-elements` |
| Agent | Vercel AI SDK (`ai`, `@ai-sdk/react`) | |
| Models | Vercel AI Gateway (plain `"provider/model"` strings) | |
| Research | Shopify `/products.json` + Firecrawl `branding` | `lib/firecrawl.ts` |
| Data | Supabase Postgres + Storage | `lib/supabase/`, `supabase/` |
| Hosting | Vercel | |

Models, by role (`lib/ai/models.ts`): chat agent `anthropic/claude-sonnet-5.5`, research and ad copy `anthropic/claude-opus-5.5`, feedback classification `anthropic/claude-haiku-5.5`, scene images `openai/gpt-image-2`, photo extension `google/gemini-3-pro-image`.

## Setup

```bash
npm install
cp .env.example .env.local   # fill in the keys
npm run dev
```

Then open http://localhost:3000/api/health. Every check should report `"ok": true`.

### Environment

See `.env.example`. The same values go in Vercel > Project > Settings > Environment Variables. `SUPABASE_SECRET_KEY` and `FIRECRAWL_API_KEY` are server only; server modules import `server-only` so they cannot leak into a client bundle.

### Supabase

Migrations live in `supabase/migrations`. Link once, then push to the hosted project:

```bash
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push --remote   # without --remote, CLI 3.x targets the local stack
```

For a local database (Docker): `npx supabase start` applies all migrations, `npx supabase db reset` re-applies them from scratch.

After a schema change is pushed, regenerate `lib/supabase/database.types.ts` with `npm run db:types`.

## Deployment

Production: https://ploy-takehome-opal.vercel.app (health: `/api/health`). Vercel deploys every push to `main` from the GitHub integration.

The repo is private on a Vercel Hobby project, so Vercel only builds commits whose author is the project owner's GitHub account. Commits by any other author are blocked ("commit author did not have contributing access"). This repo's local git config sets the owner as author.

## Research

```bash
npm run research -- loopycases.com
```

Runs the research pipeline (`lib/research`) against the database in `.env.local` and prints the brand, product sync counts, the kit with each field's `scraped`/`inferred` label, and every job with its cost. Re-running updates the same brand, archives products that left the store and adds a new kit version.

1. `createBrand`: detects the Shopify store and saves the brand under its primary domain (`ingesting`).
2. In parallel: `ingestStore` (`product_sync` job) and the Firecrawl homepage scrape (`crawl` job).
3. `extractBrandKit` (`researching`): one research-model call (`brand_research` job) writes voice, value prop, audience and tone; colors, fonts and logo come from the scrape. A field is `scraped` only if its evidence is a verbatim quote from the site, otherwise it is downgraded to `inferred`.
4. The logo is copied to Storage, kit v(n) is saved via `create_brand_kit`, and the brand moves to `needs_review`.

### Shopify detection

A store is Shopify if it serves `/products.json`. The primary domain from `/meta.json` is the brand's canonical domain. Headless storefronts (a custom frontend in front of Shopify, like hiutdenim.co.uk) don't serve it on their own domain; their homepage still references the `*.myshopify.com` store, which does. Stores whose bot protection refuses automated visitors are reported as such rather than as "not Shopify".

## Rendering

`createCampaign` plans the ads and saves each as a queued version with a full snapshot (kit, prompt, input photos, memory rules, layout). Rendering runs after the response (`after()`): generate or extend the image, crop to 1080x1920 (`sharp`), then draw the text with `next/og`. A render claims its version atomically and only the claimer can finish it; renders stuck for 5 minutes are marked failed and can be retried. Text-only edits reuse the existing picture.

Prompts keep the top third clear of faces, since the headline sits there, and the photo extension places the store's photo low in the frame. Logos are classified as light ink, dark ink or carrying their own background (`lib/creative/logo-tone.ts`) so they always get a backdrop they show on, in the ads and in the UI.

## Design

Light mode is a soft grey canvas with white rounded cards; dark mode is a night sky (pure CSS starfield in `app/globals.css`) with smoked-glass cards. The theme follows the system until the user picks one with the sun/moon toggle; the choice is saved in `localStorage` and applied by an inline script before first paint (`lib/theme.ts`). Shared surfaces are Tailwind utilities in `app/globals.css`: `surface` (cards), `raised` (pills, chips), and `tone-success` / `tone-warning` / `tone-danger` (status colors for both themes).

## Testing

| Command | What it runs | Needs |
| --- | --- | --- |
| `npm test` | Unit tests against saved Loopy data (`test/fixtures/loopy`) | nothing |
| `npm run test:int` | Database functions, storage and jobs against the local stack | `npx supabase start` |
| `npm run test:live` | Real calls to loopycases.com, Firecrawl and AI Gateway (~1 credit + ~$0.02) | `.env.local` |
| `npm run lint` / `npm run typecheck` / `npm run build` | | |

Unit tests are `*.test.ts`, integration `*.int.test.ts`, live `*.live.test.ts`, next to the code they test.

## Layout

| Path | Role |
| --- | --- |
| `lib/adapters/shopify.ts` | Shopify `/products.json` + `/meta.json` -> `CatalogProduct` (`lib/catalog.ts`) |
| `lib/adapters/firecrawl.ts` | Homepage scrape -> logo, colors, fonts, personality, text |
| `lib/adapters/image.ts` | Image generation through AI Gateway, with product photos as references |
| `lib/adapters/storage.ts` | `assets` bucket + rows; remote images are copied once per brand |
| `lib/research/` | URL -> brand, synced products and brand kit (`researchBrand`) |
| `scripts/` | CLI entry points (`npm run research`) |
| `lib/agent/` | Agent system prompt, tools (`researchStore`, `reviewBrandKit`, `listProducts`, `pickAngle`, `createCampaign`, `reviseAd`) |
| `app/api/chat/route.ts` | Chat endpoint; conversations are saved per brand (`lib/chat/`) |
| `lib/kit/` | Kit model, editing and confirmation (`confirm_brand_kit`) |
| `lib/campaigns/` | Planning (`create.ts`), rendering (`render.ts`), review (`revise.ts`), read models (`view.ts`) |
| `lib/creative/` | Image prompts, 9:16 framing, text compositing, fonts, logo tone |
| `lib/memory/` | Brand memory rules and feedback classification |
| `lib/supabase/fetch-all.ts` | Pages through reads past PostgREST's 1000-row cap |
| `components/brand/` | The brand workspace: chat, kit editor, ads, memory |
| `lib/jobs.ts` | `runJob`: records every paid call (status, output, cost) in `jobs` |
| `lib/ai/models.ts` | Every model id, by role |
