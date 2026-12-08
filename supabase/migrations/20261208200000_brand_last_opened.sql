-- Recent brands on the landing page are the ones opened most recently, not
-- the ones whose row changed most recently: opening a brand is not an edit.

alter table public.brands add column last_opened_at timestamptz not null default now();

-- Start from the last change, without bumping updated_at on every row.
alter table public.brands disable trigger brands_set_updated_at;
update public.brands set last_opened_at = updated_at;
alter table public.brands enable trigger brands_set_updated_at;

create index brands_workspace_opened_idx on public.brands (workspace_id, last_opened_at desc, id);
