-- Version numbering for the two append-only histories (brand kits, ad versions),
-- the demo workspace, and an upsert-friendly asset dedupe key.
--
-- Version numbers are assigned inside the database, never by the app: each
-- function locks the parent row (brand / ad) for the rest of the transaction,
-- so concurrent callers queue up and get consecutive numbers instead of racing
-- on max(version) + 1. Both are called from the server via supabase.rpc().

-- assets: PostgREST upserts (on_conflict) need a real unique constraint, not a
-- partial index. NULL source_urls (generated images) never conflict either way.
drop index public.assets_brand_source_url_key;
alter table public.assets
  add constraint assets_brand_source_url_key unique (brand_id, source_url);

-- Rejects keys the target table does not accept, so a typo in a payload fails
-- loudly instead of being silently dropped by jsonb_populate_record.
create function public.assert_known_keys(payload jsonb, allowed text[]) returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  unknown text[];
begin
  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'payload must be a JSON object' using errcode = 'invalid_parameter_value';
  end if;
  select array_agg(k order by k) into unknown
  from jsonb_object_keys(payload) as k
  where k <> all (allowed);
  if unknown is not null then
    raise exception 'unknown fields: %', array_to_string(unknown, ', ')
      using errcode = 'invalid_parameter_value';
  end if;
end;
$$;

-- create_brand_kit -----------------------------------------------------------
-- Inserts the brand's next kit version and makes it the brand's current kit.

create function public.create_brand_kit(p_brand_id uuid, p_kit jsonb)
returns public.brand_kits
language plpgsql
set search_path = ''
as $$
declare
  r public.brand_kits;
  next_version integer;
  created public.brand_kits;
begin
  perform public.assert_known_keys(p_kit, array[
    'logo_asset_id', 'colors', 'fonts', 'voice', 'value_prop', 'audience',
    'tone_tags', 'field_meta', 'research_raw', 'created_by'
  ]);

  perform 1 from public.brands where id = p_brand_id for update;
  if not found then
    raise exception 'brand % not found', p_brand_id using errcode = 'no_data_found';
  end if;

  select coalesce(max(version), 0) + 1 into next_version
  from public.brand_kits where brand_id = p_brand_id;

  r := jsonb_populate_record(null::public.brand_kits, p_kit);

  insert into public.brand_kits (
    brand_id, version, logo_asset_id, colors, fonts, voice, value_prop,
    audience, tone_tags, field_meta, research_raw, created_by
  ) values (
    p_brand_id, next_version, r.logo_asset_id,
    coalesce(r.colors, '[]'), coalesce(r.fonts, '[]'), r.voice, r.value_prop,
    r.audience, coalesce(r.tone_tags, '{}'), coalesce(r.field_meta, '{}'),
    r.research_raw, r.created_by
  )
  returning * into created;

  update public.brands set current_kit_id = created.id where id = p_brand_id;

  return created;
end;
$$;

-- create_ad_version ----------------------------------------------------------
-- Inserts the ad's next version. Does not touch ads.approved_version_id:
-- approval is a separate, explicit action.

create function public.create_ad_version(p_ad_id uuid, p_version jsonb)
returns public.ad_versions
language plpgsql
set search_path = ''
as $$
declare
  r public.ad_versions;
  next_version integer;
  created public.ad_versions;
begin
  perform public.assert_known_keys(p_version, array[
    'parent_version_id', 'origin', 'kit_id', 'variant', 'format', 'width',
    'height', 'template_id', 'template_version', 'copy', 'layout',
    'background_asset_id', 'final_asset_id', 'model', 'prompt',
    'input_asset_ids', 'feedback_ids', 'memory_ids', 'status', 'error'
  ]);

  perform 1 from public.ads where id = p_ad_id for update;
  if not found then
    raise exception 'ad % not found', p_ad_id using errcode = 'no_data_found';
  end if;

  select coalesce(max(version), 0) + 1 into next_version
  from public.ad_versions where ad_id = p_ad_id;

  r := jsonb_populate_record(null::public.ad_versions, p_version);

  insert into public.ad_versions (
    ad_id, version, parent_version_id, origin, kit_id, variant, format, width,
    height, template_id, template_version, copy, layout, background_asset_id,
    final_asset_id, model, prompt, input_asset_ids, feedback_ids, memory_ids,
    status, error
  ) values (
    p_ad_id, next_version, r.parent_version_id, r.origin, r.kit_id, r.variant,
    coalesce(r.format, '9:16'), coalesce(r.width, 1080), coalesce(r.height, 1920),
    r.template_id, r.template_version, coalesce(r.copy, '{}'),
    coalesce(r.layout, '{}'), r.background_asset_id, r.final_asset_id, r.model,
    r.prompt, coalesce(r.input_asset_ids, '{}'), coalesce(r.feedback_ids, '{}'),
    coalesce(r.memory_ids, '{}'), coalesce(r.status, 'queued'), r.error
  )
  returning * into created;

  return created;
end;
$$;

-- Server only: the publishable key must not be able to call these.
revoke execute on function public.assert_known_keys(jsonb, text[]) from public, anon, authenticated;
revoke execute on function public.create_brand_kit(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.create_ad_version(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.assert_known_keys(jsonb, text[]) to service_role;
grant execute on function public.create_brand_kit(uuid, jsonb) to service_role;
grant execute on function public.create_ad_version(uuid, jsonb) to service_role;

-- demo workspace -------------------------------------------------------------
-- Single-tenant demo: every brand lives here until auth exists. The id is
-- mirrored in lib/workspace.ts.

insert into public.workspaces (id, name)
values ('00000000-0000-0000-0000-000000000001', 'Demo')
on conflict (id) do nothing;
