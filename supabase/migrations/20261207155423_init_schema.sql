-- Initial schema: workspace -> brand -> (products, assets, brand kits, chats,
-- campaigns -> ads -> ad versions), plus feedback, brand memory and jobs.
--
-- Conventions
--   * uuid primary keys (gen_random_uuid), timestamptz timestamps.
--   * Enumerated values are text + CHECK so they can evolve with ALTER, no enum types.
--   * Every table has RLS enabled and no policies: the publishable key in the
--     browser can read nothing. The server uses the secret key, which bypasses RLS.
--   * Rows that must belong to the same parent (a brand's current kit, an ad's
--     approved version, a version's parent) are enforced with composite FKs.
--   * History is never lost by deleting a dependency: products are archived, not
--     deleted, and anything an ad version or kit depends on cannot be deleted
--     while referenced. These FKs are NO ACTION DEFERRABLE INITIALLY DEFERRED:
--     checked at commit, so a direct delete is still rejected, but deleting a
--     whole brand or workspace can finish cascading down every path first.

create function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- workspaces ---------------------------------------------------------------

create table public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- brands -------------------------------------------------------------------

create table public.brands (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  store_url       text not null,
  domain          text not null check (domain = lower(domain)),
  name            text,
  platform        text check (platform in ('shopify', 'other')),
  current_kit_id  uuid, -- FK added after brand_kits exists
  status          text not null default 'pending'
                  check (status in ('pending', 'ingesting', 'researching', 'needs_review', 'ready', 'failed')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (workspace_id, domain)
);

-- products -----------------------------------------------------------------

create table public.products (
  id               uuid primary key default gen_random_uuid(),
  brand_id         uuid not null references public.brands (id) on delete cascade,
  source           text not null check (source in ('shopify', 'firecrawl', 'manual')),
  external_id      text not null,
  handle           text,
  title            text not null,
  description      text,
  product_type     text,
  tags             text[] not null default '{}',
  price_min_cents  integer check (price_min_cents >= 0),
  price_max_cents  integer check (price_max_cents >= price_min_cents),
  currency         char(3),
  url              text,
  available        boolean not null default true,
  images           jsonb not null default '[]', -- source image metadata as listed by the store
  variants         jsonb not null default '[]',
  raw              jsonb,
  archived_at      timestamptz,
  synced_at        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (brand_id, source, external_id),
  unique (brand_id, id) -- target for same-brand composite FKs
);

create index products_brand_active_idx on public.products (brand_id) where archived_at is null;

-- assets -------------------------------------------------------------------
-- Files we hold in Supabase Storage (downloaded product images, logos,
-- generated backgrounds, final renders, uploads).

create table public.assets (
  id            uuid primary key default gen_random_uuid(),
  brand_id      uuid not null references public.brands (id) on delete cascade,
  product_id    uuid references public.products (id) on delete no action deferrable initially deferred,
  kind          text not null
                check (kind in ('logo', 'product_image', 'site_image', 'background', 'render', 'upload')),
  storage_path  text not null unique,
  source_url    text,
  mime          text not null,
  width         integer check (width > 0),
  height        integer check (height > 0),
  bytes         bigint check (bytes >= 0),
  created_at    timestamptz not null default now()
);

create index assets_brand_kind_idx on public.assets (brand_id, kind);
create index assets_product_idx on public.assets (product_id) where product_id is not null;
-- Re-syncing a store must not re-download the same image.
create unique index assets_brand_source_url_key on public.assets (brand_id, source_url)
  where source_url is not null;

-- brand_kits ---------------------------------------------------------------
-- Immutable, versioned snapshots. Edits insert a new version and move
-- brands.current_kit_id.

create table public.brand_kits (
  id             uuid primary key default gen_random_uuid(),
  brand_id       uuid not null references public.brands (id) on delete cascade,
  version        integer not null check (version > 0),
  logo_asset_id  uuid references public.assets (id) on delete no action deferrable initially deferred,
  colors         jsonb not null default '[]',
  fonts          jsonb not null default '[]',
  voice          text,
  value_prop     text,
  audience       text,
  tone_tags      text[] not null default '{}',
  field_meta     jsonb not null default '{}', -- per-field provenance / confidence
  research_raw   jsonb,
  created_by     text not null check (created_by in ('research', 'user', 'agent')),
  created_at     timestamptz not null default now(),
  unique (brand_id, version),
  unique (brand_id, id)
);

alter table public.brands
  add constraint brands_current_kit_fk
  foreign key (id, current_kit_id) references public.brand_kits (brand_id, id)
  deferrable initially deferred;

create index brands_current_kit_idx on public.brands (current_kit_id) where current_kit_id is not null;
create index brand_kits_logo_asset_idx on public.brand_kits (logo_asset_id) where logo_asset_id is not null;

-- chats / messages ---------------------------------------------------------
-- messages store AI SDK UIMessages: id is the client-generated message id.

create table public.chats (
  id          uuid primary key default gen_random_uuid(),
  brand_id    uuid not null references public.brands (id) on delete cascade,
  title       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index chats_brand_recent_idx on public.chats (brand_id, updated_at desc);

create table public.messages (
  chat_id     uuid not null references public.chats (id) on delete cascade,
  id          text not null,
  seq         bigint generated always as identity,
  role        text not null check (role in ('system', 'user', 'assistant')),
  parts       jsonb not null,
  metadata    jsonb,
  created_at  timestamptz not null default now(),
  primary key (chat_id, id),
  unique (chat_id, seq)
);

-- campaigns ----------------------------------------------------------------

create table public.campaigns (
  id          uuid primary key default gen_random_uuid(),
  brand_id    uuid not null references public.brands (id) on delete cascade,
  chat_id     uuid references public.chats (id) on delete set null,
  name        text not null,
  brief       text,
  angle       text,
  status      text not null default 'draft'
              check (status in ('draft', 'planning', 'generating', 'review', 'ready', 'failed', 'archived')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index campaigns_brand_recent_idx on public.campaigns (brand_id, created_at desc);
create index campaigns_chat_idx on public.campaigns (chat_id) where chat_id is not null;

create table public.campaign_products (
  campaign_id  uuid not null references public.campaigns (id) on delete cascade,
  product_id   uuid not null references public.products (id) on delete no action deferrable initially deferred,
  position     integer not null default 0,
  created_at   timestamptz not null default now(),
  primary key (campaign_id, product_id)
);

create index campaign_products_product_idx on public.campaign_products (product_id);

-- ads / ad_versions --------------------------------------------------------
-- An ad is a slot in a campaign; each generation or edit appends an immutable
-- ad_version. approved_version_id must point at one of the ad's own versions.

create table public.ads (
  id                   uuid primary key default gen_random_uuid(),
  campaign_id          uuid not null references public.campaigns (id) on delete cascade,
  product_id           uuid not null references public.products (id) on delete no action deferrable initially deferred,
  variant_external_id  text,
  position             integer not null default 0,
  concept              jsonb check (jsonb_typeof(concept) = 'object'), -- {hook, scene, angle}
  status               text not null default 'draft'
                       check (status in ('draft', 'in_review', 'approved', 'rejected', 'archived')),
  approved_version_id  uuid, -- FK added after ad_versions exists
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index ads_campaign_position_idx on public.ads (campaign_id, position);
create index ads_product_idx on public.ads (product_id);

create table public.ad_versions (
  id                   uuid primary key default gen_random_uuid(),
  ad_id                uuid not null references public.ads (id) on delete cascade,
  version              integer not null check (version > 0),
  parent_version_id    uuid,
  origin               text not null check (origin in ('generate', 'regenerate', 'edit', 'manual')),
  kit_id               uuid not null references public.brand_kits (id) on delete no action deferrable initially deferred,
  -- {id, title, price_cents, compare_at_cents, image_url} as rendered
  variant              jsonb check (jsonb_typeof(variant) = 'object'),
  format               text not null default '9:16',
  width                integer not null default 1080 check (width > 0),
  height               integer not null default 1920 check (height > 0),
  template_id          text,
  template_version     integer,
  copy                 jsonb not null default '{}',
  layout               jsonb not null default '{}',
  background_asset_id  uuid references public.assets (id) on delete no action deferrable initially deferred,
  final_asset_id       uuid references public.assets (id) on delete no action deferrable initially deferred,
  model                text,
  prompt               text,
  -- Provenance snapshots of what this version was generated from.
  input_asset_ids      uuid[] not null default '{}',
  feedback_ids         uuid[] not null default '{}',
  memory_ids           uuid[] not null default '{}',
  status               text not null default 'queued'
                       check (status in ('queued', 'generating', 'ready', 'failed')),
  error                text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (ad_id, version),
  unique (ad_id, id),
  foreign key (ad_id, parent_version_id) references public.ad_versions (ad_id, id)
);

alter table public.ads
  add constraint ads_approved_version_fk
  foreign key (id, approved_version_id) references public.ad_versions (ad_id, id)
  deferrable initially deferred;

create index ads_approved_version_idx on public.ads (approved_version_id) where approved_version_id is not null;
create index ad_versions_kit_idx on public.ad_versions (kit_id);

-- Everything that describes what produced a version is fixed at insert. Only the
-- generation outputs (status, error, background/final asset) may change, and
-- only until the version is ready; a ready version is frozen.
create function public.ad_versions_guard_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.ad_id, new.version, new.parent_version_id, new.origin, new.kit_id,
      new.variant, new.format, new.width, new.height, new.template_id,
      new.template_version, new.copy, new.layout, new.model, new.prompt,
      new.input_asset_ids, new.feedback_ids, new.memory_ids, new.created_at)
     is distinct from
     (old.id, old.ad_id, old.version, old.parent_version_id, old.origin, old.kit_id,
      old.variant, old.format, old.width, old.height, old.template_id,
      old.template_version, old.copy, old.layout, old.model, old.prompt,
      old.input_asset_ids, old.feedback_ids, old.memory_ids, old.created_at)
  then
    raise exception 'ad_versions % : snapshot columns are immutable; insert a new version instead', old.id
      using errcode = 'restrict_violation';
  end if;

  if old.status = 'ready'
     and (new.status, new.error, new.background_asset_id, new.final_asset_id)
         is distinct from
         (old.status, old.error, old.background_asset_id, old.final_asset_id)
  then
    raise exception 'ad_versions % is ready and can no longer change', old.id
      using errcode = 'restrict_violation';
  end if;

  return new;
end;
$$;

create trigger ad_versions_guard_update before update on public.ad_versions
  for each row execute function public.ad_versions_guard_update();
create index ad_versions_background_asset_idx on public.ad_versions (background_asset_id) where background_asset_id is not null;
create index ad_versions_final_asset_idx on public.ad_versions (final_asset_id) where final_asset_id is not null;

-- feedback / brand_memory --------------------------------------------------

create table public.feedback (
  id             uuid primary key default gen_random_uuid(),
  brand_id       uuid not null references public.brands (id) on delete cascade,
  campaign_id    uuid references public.campaigns (id) on delete cascade,
  ad_id          uuid references public.ads (id) on delete cascade,
  ad_version_id  uuid references public.ad_versions (id) on delete cascade,
  source         text not null check (source in ('user', 'chat', 'agent', 'performance')),
  kind           text not null check (kind in ('approve', 'reject', 'comment', 'edit_request')),
  body           text,
  created_at     timestamptz not null default now()
);

create index feedback_brand_recent_idx on public.feedback (brand_id, created_at desc);
create index feedback_campaign_idx on public.feedback (campaign_id) where campaign_id is not null;
create index feedback_ad_idx on public.feedback (ad_id) where ad_id is not null;
create index feedback_ad_version_idx on public.feedback (ad_version_id) where ad_version_id is not null;

create table public.brand_memory (
  id                  uuid primary key default gen_random_uuid(),
  brand_id            uuid not null references public.brands (id) on delete cascade,
  rule                text not null,
  source_feedback_id  uuid references public.feedback (id) on delete set null,
  active              boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index brand_memory_brand_active_idx on public.brand_memory (brand_id) where active;
create index brand_memory_source_feedback_idx on public.brand_memory (source_feedback_id)
  where source_feedback_id is not null;

-- jobs ---------------------------------------------------------------------
-- One row per unit of background/LLM work, for status, retries and cost.

create table public.jobs (
  id             uuid primary key default gen_random_uuid(),
  brand_id       uuid not null references public.brands (id) on delete cascade,
  campaign_id    uuid references public.campaigns (id) on delete cascade,
  ad_version_id  uuid references public.ad_versions (id) on delete cascade,
  kind           text not null
                 check (kind in ('crawl', 'product_sync', 'brand_research', 'ad_copy', 'ad_image', 'ad_render')),
  status         text not null default 'queued'
                 check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  model          text,
  input          jsonb,
  output         jsonb,
  error          text,
  attempt        integer not null default 1 check (attempt > 0),
  cost_usd       numeric(12, 6) check (cost_usd >= 0),
  started_at     timestamptz,
  finished_at    timestamptz,
  created_at     timestamptz not null default now()
);

create index jobs_brand_recent_idx on public.jobs (brand_id, created_at desc);
create index jobs_active_idx on public.jobs (status, created_at) where status in ('queued', 'running');
create index jobs_campaign_idx on public.jobs (campaign_id) where campaign_id is not null;
create index jobs_ad_version_idx on public.jobs (ad_version_id) where ad_version_id is not null;

-- updated_at triggers ------------------------------------------------------

create trigger workspaces_set_updated_at   before update on public.workspaces   for each row execute function public.set_updated_at();
create trigger brands_set_updated_at       before update on public.brands       for each row execute function public.set_updated_at();
create trigger products_set_updated_at     before update on public.products     for each row execute function public.set_updated_at();
create trigger chats_set_updated_at        before update on public.chats        for each row execute function public.set_updated_at();
create trigger campaigns_set_updated_at    before update on public.campaigns    for each row execute function public.set_updated_at();
create trigger ads_set_updated_at          before update on public.ads          for each row execute function public.set_updated_at();
create trigger ad_versions_set_updated_at  before update on public.ad_versions  for each row execute function public.set_updated_at();
create trigger brand_memory_set_updated_at before update on public.brand_memory for each row execute function public.set_updated_at();

-- row level security -------------------------------------------------------

alter table public.workspaces        enable row level security;
alter table public.brands            enable row level security;
alter table public.products          enable row level security;
alter table public.assets            enable row level security;
alter table public.brand_kits        enable row level security;
alter table public.chats             enable row level security;
alter table public.messages          enable row level security;
alter table public.campaigns         enable row level security;
alter table public.campaign_products enable row level security;
alter table public.ads               enable row level security;
alter table public.ad_versions       enable row level security;
alter table public.feedback          enable row level security;
alter table public.brand_memory      enable row level security;
alter table public.jobs              enable row level security;

-- storage ------------------------------------------------------------------
-- Public bucket: ad renders and product images are served by plain URL.
-- Writes still go through the server secret key (no storage.objects policies).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('assets', 'assets', true, 52428800, array['image/*']);
