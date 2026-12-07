# Ploy Ads

Turn an ecommerce store URL into 9:16 portrait ads: research the brand, generate ads around real product photos, and manage campaigns with feedback, edits and approvals.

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
