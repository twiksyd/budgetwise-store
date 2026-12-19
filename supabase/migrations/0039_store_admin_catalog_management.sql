-- 0039: Admin catalog management — add, edit, archive and restore products
-- (public.gamepasses rows) inside an EXISTING game from /admin/catalog.
--
-- NOT APPLIED automatically. Run once in the Supabase SQL editor; it is safe
-- to run again (every object is created idempotently).
--
-- Design rules this migration enforces in the database itself, not only in
-- the Store's Server Actions:
--
--   * Stable identity. Edits UPDATE the same gamepasses.id in place; nothing
--     here ever deletes a gamepasses row or re-inserts a replacement. A new
--     product gets its UUID once, from the column default.
--   * Archive = availability_status 'hidden' (the existing Store convention
--     used by every owner price-list script). The row, its UUID, orders,
--     order_items, store order snapshots, artwork overrides, icon cache and
--     presentation rows are all left untouched. Restore reactivates the SAME
--     row. There is deliberately no permanent delete: orders.gamepass_id and
--     order_items.gamepass_id reference these rows (order_items uses ON
--     DELETE SET NULL, which would silently strip history), and admin_users
--     has no stronger role to gate it behind.
--   * Internal financial columns (your_cost, profit, robux_rate) are never
--     accepted from the caller. NEW products use the owner's current cost
--     basis, 290 pesos per 1,000 Robux: your_cost = round(robux * 0.29, 2),
--     profit = price - your_cost, robux_rate = 290. Existing products'
--     prices and costs are never changed by this migration. When an admin
--     edits an existing product's Robux amount, its cost is scaled by that
--     row's own existing cost-per-Robux (0.29 only if the row has no cost);
--     a price change recalculates profit only.
--   * Authorization. Every function is SECURITY DEFINER, runs with an empty
--     search_path (pg_catalog, pg_temp) and schema-qualifies every object,
--     is executable ONLY by service_role (the Store server, after
--     requireAdmin() has re-validated the caller's Supabase Auth session),
--     and additionally re-checks that p_admin_user_id is in admin_users —
--     the same model as store_assign_conversation (0021).
--   * Every change is audited in storefront_presentation_audit_log in the
--     same transaction, with before/after storefront values. Cost and profit
--     are not copied into the audit log.

begin;

-- ---------------------------------------------------------------------------
-- 1. Audit actions. Re-states every action already allowed (0017) and adds
--    the four product actions.
-- ---------------------------------------------------------------------------
alter table public.storefront_presentation_audit_log
  drop constraint if exists storefront_presentation_audit_log_action_check;

alter table public.storefront_presentation_audit_log
  add constraint storefront_presentation_audit_log_action_check
  check (
    action in (
      'update_game_order',
      'update_featured_games',
      'reset_game_order',
      'update_product_layout',
      'reset_product_layout',
      'update_product_display_name',
      'reset_product_display_name',
      'update_game_card_accent',
      'reset_game_card_accent',
      'product_created',
      'product_updated',
      'product_archived',
      'product_restored'
    )
  );

create index if not exists storefront_presentation_audit_log_product_idx
  on public.storefront_presentation_audit_log ((details ->> 'gamepassId'), created_at desc)
  where action in ('product_created', 'product_updated', 'product_archived', 'product_restored');

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------

-- Display form of a name: trimmed, internal whitespace collapsed.
create or replace function public.store_catalog_clean_name(p_value text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select nullif(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_value, '')), '\s+', ' ', 'g'), '');
$$;

-- Identity key used for duplicate detection: the owner scripts' existing
-- lower(btrim(name)) rule, with internal whitespace collapsed. Exact match
-- only — no fuzzy matching.
create or replace function public.store_catalog_name_key(p_value text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select pg_catalog.lower(public.store_catalog_clean_name(p_value));
$$;

create or replace function public.store_catalog_assert_admin(p_admin_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if p_admin_user_id is null
     or not exists (select 1 from public.admin_users where user_id = p_admin_user_id)
  then
    raise exception 'actor is not an admin' using errcode = '42501';
  end if;
end;
$$;

-- Storefront-safe view of one product. Never includes cost/profit/rate.
create or replace function public.store_catalog_product_json(p_gamepass_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select jsonb_build_object(
    'id', gp.id,
    'gameId', gp.game_id,
    'name', gp.name,
    'displayName', dn.display_name,
    'robuxAmount', gp.robux_amount,
    'price', gp.your_price,
    'availabilityStatus', gp.availability_status,
    'isActive', gp.is_active,
    'updatedAt', gp.updated_at
  )
  from public.gamepasses gp
  left join public.store_product_display_names dn on dn.gamepass_id = gp.id
  where gp.id = p_gamepass_id;
$$;

-- First other product in the game whose name or display name has one of the
-- given keys. p_visible_only restricts to rows customers can currently see.
create or replace function public.store_catalog_find_duplicate(
  p_game_id uuid,
  p_exclude_id uuid,
  p_keys text[],
  p_visible_only boolean
)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select jsonb_build_object(
    'id', gp.id,
    'name', gp.name,
    'displayName', dn.display_name,
    'archived', (not gp.is_active or gp.availability_status = 'hidden')
  )
  from public.gamepasses gp
  left join public.store_product_display_names dn on dn.gamepass_id = gp.id
  where gp.game_id = p_game_id
    and (p_exclude_id is null or gp.id <> p_exclude_id)
    and (
      public.store_catalog_name_key(gp.name) = any (p_keys)
      or (dn.display_name is not null and public.store_catalog_name_key(dn.display_name) = any (p_keys))
    )
    and (not p_visible_only or (gp.is_active and gp.availability_status <> 'hidden'))
  order by (gp.is_active and gp.availability_status <> 'hidden') desc, gp.created_at asc
  limit 1;
$$;

create or replace function public.store_catalog_validate_fields(
  p_name text,
  p_robux_amount integer,
  p_price numeric,
  p_display_name text
)
returns void
language plpgsql
stable
set search_path = pg_catalog, pg_temp
as $$
begin
  if public.store_catalog_clean_name(p_name) is null then
    raise exception 'Product name is required' using errcode = '22023';
  end if;
  if pg_catalog.char_length(public.store_catalog_clean_name(p_name)) > 120 then
    raise exception 'Product name must be 120 characters or less' using errcode = '22023';
  end if;
  if p_display_name is not null
     and pg_catalog.char_length(public.store_catalog_clean_name(p_display_name)) > 80
  then
    raise exception 'Display name must be 80 characters or less' using errcode = '22023';
  end if;
  if p_robux_amount is null or p_robux_amount < 1 or p_robux_amount > 1000000 then
    raise exception 'Robux amount must be a whole number from 1 to 1,000,000' using errcode = '22023';
  end if;
  if p_price is null or p_price <= 0 or p_price > 1000000 then
    raise exception 'Selling price must be greater than 0' using errcode = '22023';
  end if;
  if p_price <> pg_catalog.round(p_price, 2) then
    raise exception 'Selling price can have at most 2 decimal places' using errcode = '22023';
  end if;
end;
$$;

-- Writes (or clears) the storefront display name. A display name equal to
-- the product name is stored as "no display name".
create or replace function public.store_catalog_apply_display_name(
  p_gamepass_id uuid,
  p_game_id uuid,
  p_name text,
  p_display_name text,
  p_admin_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_display text := public.store_catalog_clean_name(p_display_name);
begin
  if v_display is not null and v_display = public.store_catalog_clean_name(p_name) then
    v_display := null;
  end if;

  if v_display is null then
    delete from public.store_product_display_names where gamepass_id = p_gamepass_id;
  else
    insert into public.store_product_display_names (gamepass_id, game_id, display_name, updated_by)
    values (p_gamepass_id, p_game_id, v_display, p_admin_user_id)
    on conflict (gamepass_id) do update
      set game_id = excluded.game_id,
          display_name = excluded.display_name,
          updated_by = excluded.updated_by;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Create
-- Cost basis for NEW products: 290 pesos per 1,000 Robux.
-- Returns {status: 'ok', product} | {status: 'conflict', conflict}
-- ---------------------------------------------------------------------------
create or replace function public.store_admin_create_gamepass(
  p_game_id uuid,
  p_name text,
  p_robux_amount integer,
  p_price numeric,
  p_display_name text,
  p_admin_user_id uuid,
  p_admin_email text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_owner uuid;
  v_game_name text;
  v_name text := public.store_catalog_clean_name(p_name);
  v_display text := public.store_catalog_clean_name(p_display_name);
  v_keys text[];
  v_conflict jsonb;
  v_cost numeric;
  v_id uuid;
  v_product jsonb;
begin
  perform public.store_catalog_assert_admin(p_admin_user_id);

  if p_game_id is null then
    raise exception 'p_game_id is required' using errcode = '22023';
  end if;

  -- Serializes concurrent creates/renames within this game so two admins
  -- cannot both pass the duplicate check. NO KEY UPDATE does not block
  -- foreign-key checks against the game.
  select user_id, name into v_owner, v_game_name
  from public.games
  where id = p_game_id
  for no key update;

  if not found then
    raise exception 'Game % does not exist', p_game_id using errcode = 'P0002';
  end if;

  perform public.store_catalog_validate_fields(p_name, p_robux_amount, p_price, p_display_name);

  v_keys := array[public.store_catalog_name_key(v_name)];
  if v_display is not null then
    v_keys := v_keys || public.store_catalog_name_key(v_display);
  end if;

  v_conflict := public.store_catalog_find_duplicate(p_game_id, null, v_keys, false);
  if v_conflict is not null then
    return jsonb_build_object('status', 'conflict', 'conflict', v_conflict);
  end if;

  v_cost := pg_catalog.round(p_robux_amount * 0.29, 2);

  insert into public.gamepasses (
    user_id, game_id, name, robux_amount, your_price,
    robux_rate, your_cost, profit, is_active, availability_status
  )
  values (
    v_owner, p_game_id, v_name, p_robux_amount, p_price,
    290, v_cost, p_price - v_cost, true, 'available'
  )
  returning id into v_id;

  perform public.store_catalog_apply_display_name(v_id, p_game_id, v_name, v_display, p_admin_user_id);

  v_product := public.store_catalog_product_json(v_id);

  insert into public.storefront_presentation_audit_log (action, admin_user_id, admin_email, details)
  values (
    'product_created', p_admin_user_id, p_admin_email,
    jsonb_build_object(
      'gamepassId', v_id,
      'gameId', p_game_id,
      'gameName', v_game_name,
      'before', null,
      'after', v_product
    )
  );

  return jsonb_build_object('status', 'ok', 'product', v_product);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Update in place (same UUID). p_expected carries the storefront values
--    the admin was looking at; if the row has changed since, nothing is
--    written and the current values come back as status 'stale'.
-- Returns {status: 'ok', changed, product} | {status: 'stale', product}
--       | {status: 'conflict', conflict}
-- ---------------------------------------------------------------------------
create or replace function public.store_admin_update_gamepass(
  p_game_id uuid,
  p_gamepass_id uuid,
  p_name text,
  p_robux_amount integer,
  p_price numeric,
  p_display_name text,
  p_expected jsonb,
  p_admin_user_id uuid,
  p_admin_email text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_row record;
  v_game_name text;
  v_current_display text;
  v_name text := public.store_catalog_clean_name(p_name);
  v_display text := public.store_catalog_clean_name(p_display_name);
  v_keys text[];
  v_conflict jsonb;
  v_cost numeric;
  v_before jsonb;
  v_after jsonb;
  v_changed text[] := '{}';
begin
  perform public.store_catalog_assert_admin(p_admin_user_id);

  if p_game_id is null or p_gamepass_id is null then
    raise exception 'p_game_id and p_gamepass_id are required' using errcode = '22023';
  end if;
  if p_expected is null or jsonb_typeof(p_expected) <> 'object' then
    raise exception 'p_expected is required' using errcode = '22023';
  end if;

  select name into v_game_name
  from public.games
  where id = p_game_id
  for no key update;

  if not found then
    raise exception 'Game % does not exist', p_game_id using errcode = 'P0002';
  end if;

  select id, game_id, name, robux_amount, your_price, your_cost, is_active, availability_status
  into v_row
  from public.gamepasses
  where id = p_gamepass_id
  for update;

  if not found then
    raise exception 'Product % does not exist', p_gamepass_id using errcode = 'P0002';
  end if;
  if v_row.game_id is distinct from p_game_id then
    raise exception 'Product % does not belong to game %', p_gamepass_id, p_game_id using errcode = '42501';
  end if;

  select display_name into v_current_display
  from public.store_product_display_names
  where gamepass_id = p_gamepass_id;

  v_before := public.store_catalog_product_json(p_gamepass_id);

  if (p_expected ->> 'name') is distinct from v_row.name
     or (p_expected ->> 'robuxAmount')::integer is distinct from v_row.robux_amount
     or (p_expected ->> 'price')::numeric is distinct from v_row.your_price
     or (p_expected ->> 'displayName') is distinct from v_current_display
     or (p_expected ->> 'availabilityStatus') is distinct from v_row.availability_status::text
     or (p_expected ->> 'isActive')::boolean is distinct from v_row.is_active
  then
    return jsonb_build_object('status', 'stale', 'product', v_before);
  end if;

  perform public.store_catalog_validate_fields(p_name, p_robux_amount, p_price, p_display_name);

  if v_display is not null and v_display = v_name then
    v_display := null;
  end if;

  if v_name is distinct from v_row.name then v_changed := pg_catalog.array_append(v_changed, 'name'); end if;
  if p_robux_amount is distinct from v_row.robux_amount then v_changed := pg_catalog.array_append(v_changed, 'robuxAmount'); end if;
  if p_price is distinct from v_row.your_price then v_changed := pg_catalog.array_append(v_changed, 'price'); end if;
  if v_display is distinct from v_current_display then v_changed := pg_catalog.array_append(v_changed, 'displayName'); end if;

  if pg_catalog.cardinality(v_changed) = 0 then
    return jsonb_build_object('status', 'ok', 'changed', false, 'product', v_before);
  end if;

  if 'name' = any (v_changed) or 'displayName' = any (v_changed) then
    v_keys := array[public.store_catalog_name_key(v_name)];
    if v_display is not null then
      v_keys := v_keys || public.store_catalog_name_key(v_display);
    end if;
    v_conflict := public.store_catalog_find_duplicate(p_game_id, p_gamepass_id, v_keys, false);
    if v_conflict is not null then
      return jsonb_build_object('status', 'conflict', 'conflict', v_conflict);
    end if;
  end if;

  v_cost := v_row.your_cost;
  if 'robuxAmount' = any (v_changed) then
    if coalesce(v_row.robux_amount, 0) > 0 and coalesce(v_row.your_cost, 0) > 0 then
      -- Keep this product's own existing cost-per-Robux.
      v_cost := pg_catalog.round(v_row.your_cost * p_robux_amount / v_row.robux_amount, 2);
    else
      -- Row has no usable cost: fall back to the current basis.
      v_cost := pg_catalog.round(p_robux_amount * 0.29, 2);
    end if;
  end if;

  update public.gamepasses
  set name = v_name,
      robux_amount = p_robux_amount,
      your_price = p_price,
      your_cost = v_cost,
      profit = case
        when 'robuxAmount' = any (v_changed) or 'price' = any (v_changed) then p_price - v_cost
        else profit
      end,
      updated_at = now()
  where id = p_gamepass_id;

  if 'displayName' = any (v_changed) or 'name' = any (v_changed) then
    perform public.store_catalog_apply_display_name(p_gamepass_id, p_game_id, v_name, v_display, p_admin_user_id);
  end if;

  v_after := public.store_catalog_product_json(p_gamepass_id);

  insert into public.storefront_presentation_audit_log (action, admin_user_id, admin_email, details)
  values (
    'product_updated', p_admin_user_id, p_admin_email,
    jsonb_build_object(
      'gamepassId', p_gamepass_id,
      'gameId', p_game_id,
      'gameName', v_game_name,
      'changedFields', to_jsonb(v_changed),
      'costRecalculated', ('robuxAmount' = any (v_changed)),
      'before', v_before,
      'after', v_after
    )
  );

  return jsonb_build_object('status', 'ok', 'changed', true, 'product', v_after);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Archive / restore the SAME row.
-- Returns {status: 'ok', changed, product} | {status: 'conflict', conflict}
-- ---------------------------------------------------------------------------
create or replace function public.store_admin_set_gamepass_archived(
  p_game_id uuid,
  p_gamepass_id uuid,
  p_archived boolean,
  p_admin_user_id uuid,
  p_admin_email text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_row record;
  v_game_name text;
  v_display text;
  v_is_archived boolean;
  v_keys text[];
  v_conflict jsonb;
  v_before jsonb;
  v_after jsonb;
begin
  perform public.store_catalog_assert_admin(p_admin_user_id);

  if p_game_id is null or p_gamepass_id is null or p_archived is null then
    raise exception 'p_game_id, p_gamepass_id and p_archived are required' using errcode = '22023';
  end if;

  select name into v_game_name
  from public.games
  where id = p_game_id
  for no key update;

  if not found then
    raise exception 'Game % does not exist', p_game_id using errcode = 'P0002';
  end if;

  select id, game_id, name, is_active, availability_status
  into v_row
  from public.gamepasses
  where id = p_gamepass_id
  for update;

  if not found then
    raise exception 'Product % does not exist', p_gamepass_id using errcode = 'P0002';
  end if;
  if v_row.game_id is distinct from p_game_id then
    raise exception 'Product % does not belong to game %', p_gamepass_id, p_game_id using errcode = '42501';
  end if;

  v_is_archived := (not v_row.is_active) or v_row.availability_status = 'hidden';
  v_before := public.store_catalog_product_json(p_gamepass_id);

  if v_is_archived = p_archived then
    return jsonb_build_object('status', 'ok', 'changed', false, 'product', v_before);
  end if;

  if p_archived then
    update public.gamepasses
    set availability_status = 'hidden',
        updated_at = now()
    where id = p_gamepass_id;
  else
    select display_name into v_display
    from public.store_product_display_names
    where gamepass_id = p_gamepass_id;

    v_keys := array[public.store_catalog_name_key(v_row.name)];
    if v_display is not null then
      v_keys := v_keys || public.store_catalog_name_key(v_display);
    end if;

    -- Never let a restore put two same-named products on sale.
    v_conflict := public.store_catalog_find_duplicate(p_game_id, p_gamepass_id, v_keys, true);
    if v_conflict is not null then
      return jsonb_build_object('status', 'conflict', 'conflict', v_conflict);
    end if;

    update public.gamepasses
    set is_active = true,
        availability_status = 'available',
        updated_at = now()
    where id = p_gamepass_id;
  end if;

  v_after := public.store_catalog_product_json(p_gamepass_id);

  insert into public.storefront_presentation_audit_log (action, admin_user_id, admin_email, details)
  values (
    case when p_archived then 'product_archived' else 'product_restored' end,
    p_admin_user_id, p_admin_email,
    jsonb_build_object(
      'gamepassId', p_gamepass_id,
      'gameId', p_game_id,
      'gameName', v_game_name,
      'before', v_before,
      'after', v_after
    )
  );

  return jsonb_build_object('status', 'ok', 'changed', true, 'product', v_after);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Privileges: service_role only (the Store server after requireAdmin()).
-- ---------------------------------------------------------------------------
revoke all on function public.store_catalog_clean_name(text) from public, anon, authenticated;
revoke all on function public.store_catalog_name_key(text) from public, anon, authenticated;
revoke all on function public.store_catalog_assert_admin(uuid) from public, anon, authenticated;
revoke all on function public.store_catalog_product_json(uuid) from public, anon, authenticated;
revoke all on function public.store_catalog_find_duplicate(uuid, uuid, text[], boolean) from public, anon, authenticated;
revoke all on function public.store_catalog_validate_fields(text, integer, numeric, text) from public, anon, authenticated;
revoke all on function public.store_catalog_apply_display_name(uuid, uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.store_admin_create_gamepass(uuid, text, integer, numeric, text, uuid, text) from public, anon, authenticated;
revoke all on function public.store_admin_update_gamepass(uuid, uuid, text, integer, numeric, text, jsonb, uuid, text) from public, anon, authenticated;
revoke all on function public.store_admin_set_gamepass_archived(uuid, uuid, boolean, uuid, text) from public, anon, authenticated;

grant execute on function public.store_admin_create_gamepass(uuid, text, integer, numeric, text, uuid, text) to service_role;
grant execute on function public.store_admin_update_gamepass(uuid, uuid, text, integer, numeric, text, jsonb, uuid, text) to service_role;
grant execute on function public.store_admin_set_gamepass_archived(uuid, uuid, boolean, uuid, text) to service_role;

commit;
