-- Review and memory: atomic brand kit confirmation, ad approval, and a job
-- kind for classifying feedback into brand memory.

alter table public.jobs drop constraint jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check check (kind in (
  'crawl', 'product_sync', 'brand_research', 'ad_copy', 'ad_image', 'ad_render', 'feedback_classify'
));

-- confirm_brand_kit ------------------------------------------------------------
-- Confirms the kit the user reviewed, in one transaction:
--   * the brand row is locked, and the kit the user edited (p_base_kit_id)
--     must still be the brand's current kit, else SQLSTATE PT409 (PostgREST
--     answers HTTP 409), so two tabs or a re-run of research cannot interleave;
--   * p_kit null: the current kit is confirmed as-is;
--   * p_kit set: a new version is saved and each change is recorded as feedback;
--   * the brand becomes ready.

create function public.confirm_brand_kit(
  p_brand_id uuid,
  p_base_kit_id uuid,
  p_kit jsonb,
  p_changes text[]
)
returns public.brand_kits
language plpgsql
set search_path = ''
as $$
declare
  current_id uuid;
  logo_id uuid;
  result public.brand_kits;
begin
  select current_kit_id into current_id from public.brands where id = p_brand_id for update;
  if not found then
    raise exception 'brand % not found', p_brand_id using errcode = 'no_data_found';
  end if;
  if current_id is distinct from p_base_kit_id then
    raise exception 'The brand kit changed since you opened it. Reload to see the latest version.'
      using errcode = 'PT409';
  end if;

  if p_kit is null then
    select * into result from public.brand_kits where id = p_base_kit_id;
  else
    logo_id := nullif(p_kit ->> 'logo_asset_id', '')::uuid;
    if logo_id is not null and not exists (
      select 1 from public.assets where id = logo_id and brand_id = p_brand_id
    ) then
      raise exception 'That logo does not belong to this brand.' using errcode = 'invalid_parameter_value';
    end if;

    result := public.create_brand_kit(p_brand_id, p_kit);

    insert into public.feedback (brand_id, source, kind, body)
    select p_brand_id, 'user', 'comment', format('Brand kit v%s: %s', result.version, change)
    from unnest(coalesce(p_changes, '{}')) as change;
  end if;

  update public.brands set status = 'ready' where id = p_brand_id;
  return result;
end;
$$;

-- approve_ad_version -----------------------------------------------------------
-- Approves one finished version of an ad and records the approval as
-- feedback. The campaign becomes ready once every ad in it is approved.

create function public.approve_ad_version(p_version_id uuid)
returns public.ads
language plpgsql
set search_path = ''
as $$
declare
  v public.ad_versions;
  a public.ads;
  c public.campaigns;
begin
  select * into v from public.ad_versions where id = p_version_id;
  if not found then
    raise exception 'ad version % not found', p_version_id using errcode = 'no_data_found';
  end if;

  perform 1 from public.ads where id = v.ad_id for update;
  if v.status <> 'ready' then
    raise exception 'Only a finished ad can be approved.' using errcode = 'PT409';
  end if;

  update public.ads set approved_version_id = v.id, status = 'approved'
  where id = v.ad_id
  returning * into a;

  select * into c from public.campaigns where id = a.campaign_id;

  insert into public.feedback (brand_id, campaign_id, ad_id, ad_version_id, source, kind)
  values (c.brand_id, c.id, a.id, v.id, 'user', 'approve');

  if not exists (select 1 from public.ads where campaign_id = c.id and status <> 'approved') then
    update public.campaigns set status = 'ready' where id = c.id;
  end if;

  return a;
end;
$$;

revoke execute on function public.confirm_brand_kit(uuid, uuid, jsonb, text[]) from public, anon, authenticated;
revoke execute on function public.approve_ad_version(uuid) from public, anon, authenticated;
grant execute on function public.confirm_brand_kit(uuid, uuid, jsonb, text[]) to service_role;
grant execute on function public.approve_ad_version(uuid) to service_role;
