-- 0039 admin catalog management. Run after 00_supabase_stub.sql,
-- 60_catalog_stub.sql and the 0039 migration (twice). Each check raises
-- 'ok - ...' or fails the run.

-- ---------------------------------------------------------------- fixtures
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'customer@example.test');
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.profiles (id) values ('00000000-0000-0000-0000-00000000000f');

insert into public.games (id, user_id, name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f', 'Karinderya'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000f', 'Other Game');

insert into public.gamepasses (id, user_id, game_id, name, robux_amount, your_price, robux_rate, your_cost, profit, status, is_active, availability_status) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f', '10000000-0000-0000-0000-000000000001', 'Sakura Pass', 99, 39, 306, 30.29, 8.71, 'Okay', true, 'available'),
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000f', '10000000-0000-0000-0000-000000000001', 'VIP', 199, 79, 306, 60.89, 18.11, 'Okay', true, 'hidden'),
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000f', '10000000-0000-0000-0000-000000000001', 'Old Pass', 49, 20, 290, 14.21, 5.79, 'Bad', false, 'available'),
  ('20000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-00000000000f', '10000000-0000-0000-0000-000000000001', 'old  pass', 59, 25, 306, 18.05, 6.95, 'Okay', true, 'available'),
  ('20000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000f', '10000000-0000-0000-0000-000000000002', 'Other Pass', 99, 39, 306, 30.29, 8.71, 'Okay', true, 'available');

insert into public.orders (id, user_id, order_number, gamepass_id, robux_amount, selling_price, cost, profit, status) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000f', 'BW-AAAAAA', '20000000-0000-0000-0000-000000000001', 99, 39, 30.29, 8.71, 'pending');
insert into public.order_items (order_id, gamepass_id, gamepass_name, game_name, robux_amount, selling_price, cost, profit) values
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Sakura Pass', 'Karinderya', 99, 39, 30.29, 8.71);
insert into public.product_artwork_overrides (gamepass_id, source, icon_url, game_id) values
  ('20000000-0000-0000-0000-000000000001', 'manual', 'https://example.test/sakura.png', '10000000-0000-0000-0000-000000000001');


-- ------------------------------------------------------------ privileges
set role anon;
do $$
begin
  begin
    perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'X', 10, 5, null, '00000000-0000-0000-0000-0000000000a1', null);
    raise exception 'FAIL anon executed store_admin_create_gamepass';
  exception when insufficient_privilege then raise notice 'ok - anon cannot create a product';
  end;
  begin
    perform public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'X', 10, 5, null, '{}', '00000000-0000-0000-0000-0000000000a1', null);
    raise exception 'FAIL anon executed store_admin_update_gamepass';
  exception when insufficient_privilege then raise notice 'ok - anon cannot edit a product';
  end;
  begin
    perform public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', true, '00000000-0000-0000-0000-0000000000a1', null);
    raise exception 'FAIL anon executed store_admin_set_gamepass_archived';
  exception when insufficient_privilege then raise notice 'ok - anon cannot archive a product';
  end;
  begin
    perform 1 from public.gamepasses;
    raise exception 'FAIL anon read gamepasses';
  exception when insufficient_privilege then raise notice 'ok - anon cannot read the raw gamepasses table';
  end;
end $$;
reset role;

-- Even a signed-in ADMIN session cannot call the RPCs directly with the
-- anon key: only the Store server (service_role) can.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
do $$
begin
  begin
    perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'X', 10, 5, null, '00000000-0000-0000-0000-0000000000a1', null);
    raise exception 'FAIL authenticated executed store_admin_create_gamepass';
  exception when insufficient_privilege then raise notice 'ok - authenticated (even an admin session) cannot call create directly';
  end;
  begin
    perform public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', true, '00000000-0000-0000-0000-0000000000a1', null);
    raise exception 'FAIL authenticated executed archive';
  exception when insufficient_privilege then raise notice 'ok - authenticated cannot call archive directly';
  end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- ------------------------------------------------------------- service role
set role service_role;

do $$
begin
  -- Non-admin / missing actor.
  begin
    perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'Moon Pass', 149, 59, null, '00000000-0000-0000-0000-0000000000b2', null);
    raise exception 'FAIL non-admin actor created a product';
  exception when insufficient_privilege then raise notice 'ok - non-admin actor is rejected';
  end;
  begin
    perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'Moon Pass', 149, 59, null, null, null);
    raise exception 'FAIL null actor created a product';
  exception when insufficient_privilege then raise notice 'ok - missing actor is rejected';
  end;
end $$;

do $$
declare r jsonb; v_id uuid; v_row record;
begin
  -- Valid create.
  r := public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', '  Moon   Pass ', 149, 59, null, '00000000-0000-0000-0000-0000000000a1', 'admin@example.test');
  if r ->> 'status' <> 'ok' then raise exception 'FAIL create: %', r; end if;
  v_id := (r -> 'product' ->> 'id')::uuid;
  select * into v_row from public.gamepasses where id = v_id;
  if v_row.name <> 'Moon Pass' or v_row.robux_amount <> 149 or v_row.your_price <> 59 then raise exception 'FAIL created values %', row_to_json(v_row); end if;
  if v_row.your_cost <> 43.21 or v_row.profit <> 15.79 or v_row.robux_rate <> 290 then raise exception 'FAIL derived internals %', row_to_json(v_row); end if;
  if v_row.user_id <> '00000000-0000-0000-0000-00000000000f' or not v_row.is_active or v_row.availability_status <> 'available' then raise exception 'FAIL owner/state %', row_to_json(v_row); end if;
  if v_row.status <> 'Okay' then raise exception 'FAIL status default changed'; end if;
  raise notice 'ok - valid create derives cost/profit server-side at 290/1,000 Robux and uses the game owner';

  if (r -> 'product') ?| array['your_cost', 'cost', 'profit', 'robux_rate', 'costPerRobux'] then raise exception 'FAIL internal field returned: %', r; end if;
  raise notice 'ok - create returns no internal financial fields';

  if not exists (select 1 from public.store_gamepasses where id = v_id and name = 'Moon Pass' and price = 59) then raise exception 'FAIL new product not on storefront view'; end if;
  raise notice 'ok - new product appears in store_gamepasses';

  if not exists (
    select 1 from public.storefront_presentation_audit_log
    where action = 'product_created' and (details ->> 'gamepassId')::uuid = v_id
      and admin_user_id = '00000000-0000-0000-0000-0000000000a1' and details -> 'after' ->> 'name' = 'Moon Pass'
      and details ->> 'gameId' = '10000000-0000-0000-0000-000000000001'
  ) then raise exception 'FAIL product_created audit missing'; end if;
  if exists (select 1 from public.storefront_presentation_audit_log where details::text ilike '%cost%' or details::text ilike '%profit%') then
    raise exception 'FAIL audit log contains cost/profit';
  end if;
  raise notice 'ok - product_created audited with actor, game, after values and no cost';

  -- Duplicates.
  r := public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', ' sakura   PASS ', 99, 39, null, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'conflict' or r -> 'conflict' ->> 'id' <> '20000000-0000-0000-0000-000000000001' then raise exception 'FAIL duplicate visible: %', r; end if;
  raise notice 'ok - duplicate of a visible product is a conflict naming the existing row';

  r := public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'vip', 199, 79, null, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'conflict' or (r -> 'conflict' ->> 'archived')::boolean is not true then raise exception 'FAIL duplicate archived: %', r; end if;
  raise notice 'ok - duplicate of an archived product is a conflict marked archived';

  r := public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000002', 'Sakura Pass', 99, 39, null, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'ok' then raise exception 'FAIL same name in another game should be allowed: %', r; end if;
  raise notice 'ok - duplicate check is scoped to the selected game';

  r := public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'Sakura Pass II', 99, 39, null, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'ok' then raise exception 'FAIL near-name must not be fuzzy-merged: %', r; end if;
  raise notice 'ok - no fuzzy matching (Sakura Pass II is a distinct product)';

  -- Validation.
  begin perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'Zero', 0, 10, null, '00000000-0000-0000-0000-0000000000a1', null); raise exception 'FAIL robux 0';
  exception when invalid_parameter_value then raise notice 'ok - Robux 0 rejected'; end;
  begin perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'Neg', -5, 10, null, '00000000-0000-0000-0000-0000000000a1', null); raise exception 'FAIL robux negative';
  exception when invalid_parameter_value then raise notice 'ok - negative Robux rejected'; end;
  begin perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'Free', 10, 0, null, '00000000-0000-0000-0000-0000000000a1', null); raise exception 'FAIL price 0';
  exception when invalid_parameter_value then raise notice 'ok - price 0 rejected'; end;
  begin perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'Neg price', 10, -1, null, '00000000-0000-0000-0000-0000000000a1', null); raise exception 'FAIL price negative';
  exception when invalid_parameter_value then raise notice 'ok - negative price rejected'; end;
  begin perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'Fraction', 10, 5.555, null, '00000000-0000-0000-0000-0000000000a1', null); raise exception 'FAIL 3dp price';
  exception when invalid_parameter_value then raise notice 'ok - price with 3 decimals rejected'; end;
  begin perform public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', '   ', 10, 5, null, '00000000-0000-0000-0000-0000000000a1', null); raise exception 'FAIL blank name';
  exception when invalid_parameter_value then raise notice 'ok - blank name rejected'; end;
  begin perform public.store_admin_create_gamepass('10000000-0000-0000-0000-0000000000ff', 'Ghost', 10, 5, null, '00000000-0000-0000-0000-0000000000a1', null); raise exception 'FAIL missing game';
  exception when no_data_found then raise notice 'ok - nonexistent game rejected'; end;
end $$;

-- Owner's worked examples of the 290/1,000 basis.
do $$
declare r jsonb; v_case record; v_row record;
begin
  for v_case in select * from (values (39, 11.31), (79, 22.91), (99, 28.71), (299, 86.71), (399, 115.71)) as t(robux, cost)
  loop
    r := public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000002', 'Example ' || v_case.robux, v_case.robux, 150, null, '00000000-0000-0000-0000-0000000000a1', null);
    if r ->> 'status' <> 'ok' then raise exception 'FAIL example create %: %', v_case.robux, r; end if;
    select * into v_row from public.gamepasses where id = (r -> 'product' ->> 'id')::uuid;
    if v_row.your_cost <> v_case.cost or v_row.profit <> 150 - v_case.cost then
      raise exception 'FAIL example % expected cost %, got %', v_case.robux, v_case.cost, row_to_json(v_row);
    end if;
  end loop;
  raise notice 'ok - new-product costs match the owner examples (39->11.31 ... 399->115.71)';

  r := public.store_admin_create_gamepass('10000000-0000-0000-0000-000000000001', 'Star Pass', 100, 50, 'Star ✦', '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'ok' or r -> 'product' ->> 'displayName' <> 'Star ✦' then raise exception 'FAIL display name not saved: %', r; end if;
  raise notice 'ok - an optional storefront display name is saved on create';
end $$;

-- ------------------------------------------------------------------- edits
do $$
declare r jsonb; v_row record; v_expected jsonb;
begin
  v_expected := jsonb_build_object('name', 'Sakura Pass', 'robuxAmount', 99, 'price', 39, 'displayName', null, 'availabilityStatus', 'available', 'isActive', true);

  r := public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Sakura Pass Deluxe', 99, 45, null, v_expected, '00000000-0000-0000-0000-0000000000a1', 'admin@example.test');
  if r ->> 'status' <> 'ok' or (r ->> 'changed')::boolean is not true then raise exception 'FAIL rename+price: %', r; end if;
  select * into v_row from public.gamepasses where id = '20000000-0000-0000-0000-000000000001';
  if v_row.name <> 'Sakura Pass Deluxe' or v_row.your_price <> 45 or v_row.your_cost <> 30.29 or v_row.profit <> 14.71 then raise exception 'FAIL edit values %', row_to_json(v_row); end if;
  if (select count(*) from public.gamepasses where id = '20000000-0000-0000-0000-000000000001') <> 1 then raise exception 'FAIL uuid'; end if;
  raise notice 'ok - rename + price edit updates the same UUID, keeps cost, recalculates profit';

  if not exists (select 1 from public.product_artwork_overrides where gamepass_id = '20000000-0000-0000-0000-000000000001' and source = 'manual') then raise exception 'FAIL artwork lost'; end if;
  raise notice 'ok - manual artwork override survives an edit';

  if not exists (select 1 from public.store_gamepasses where id = '20000000-0000-0000-0000-000000000001' and name = 'Sakura Pass Deluxe' and price = 45) then raise exception 'FAIL storefront not updated'; end if;
  raise notice 'ok - edited name and price appear in store_gamepasses';

  -- Stale: the old snapshot no longer matches.
  r := public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Someone Else', 99, 50, null, v_expected, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'stale' or r -> 'product' ->> 'name' <> 'Sakura Pass Deluxe' then raise exception 'FAIL stale: %', r; end if;
  if (select name from public.gamepasses where id = '20000000-0000-0000-0000-000000000001') <> 'Sakura Pass Deluxe' then raise exception 'FAIL stale write applied'; end if;
  raise notice 'ok - a concurrent edit from an outdated form is refused as stale';

  -- Robux change keeps the row's own cost-per-Robux (30.29/99), not 0.29.
  v_expected := jsonb_build_object('name', 'Sakura Pass Deluxe', 'robuxAmount', 99, 'price', 45, 'displayName', null, 'availabilityStatus', 'available', 'isActive', true);
  r := public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Sakura Pass Deluxe', 198, 90, null, v_expected, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'ok' then raise exception 'FAIL robux edit: %', r; end if;
  select * into v_row from public.gamepasses where id = '20000000-0000-0000-0000-000000000001';
  if v_row.your_cost <> 60.58 or v_row.profit <> 29.42 or v_row.robux_rate <> 306 or v_row.your_price <> 90 then raise exception 'FAIL robux edit cost %', row_to_json(v_row); end if;
  raise notice 'ok - Robux edit scales cost by the row''s own existing rate';

  v_expected := jsonb_build_object('name', 'Sakura Pass Deluxe', 'robuxAmount', 198, 'price', 90, 'displayName', null, 'availabilityStatus', 'available', 'isActive', true);

  -- Existing products' prices/costs are untouched by creates elsewhere.
  if (select (your_price, your_cost, robux_rate) from public.gamepasses where id = '20000000-0000-0000-0000-000000000004') is distinct from (39::numeric, 30.29::numeric, 306::numeric) then
    raise exception 'FAIL an existing product changed';
  end if;
  raise notice 'ok - existing products keep their price, cost and rate';

  -- No-op edit writes nothing.
  r := public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Sakura Pass Deluxe', 198, 90, null, v_expected, '00000000-0000-0000-0000-0000000000a1', null);
  if (r ->> 'changed')::boolean is not false then raise exception 'FAIL no-op: %', r; end if;
  raise notice 'ok - an unchanged form is a no-op';

  -- Rename into another product's name.
  r := public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'moon pass', 198, 90, null, v_expected, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'conflict' then raise exception 'FAIL rename conflict: %', r; end if;
  raise notice 'ok - renaming onto another product''s name is a conflict';

  -- Rename into another product's display name.
  r := public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Star ✦', 198, 90, null, v_expected, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'conflict' then raise exception 'FAIL display-name conflict: %', r; end if;
  raise notice 'ok - renaming onto another product''s display name is a conflict';

  -- Display name set then cleared.
  r := public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Sakura Pass Deluxe', 198, 90, 'Sakura ✿', v_expected, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'ok' or not exists (select 1 from public.store_gamepasses where id = '20000000-0000-0000-0000-000000000001' and display_name = 'Sakura ✿') then raise exception 'FAIL display set: %', r; end if;
  v_expected := v_expected || jsonb_build_object('displayName', 'Sakura ✿');
  r := public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Sakura Pass Deluxe', 198, 90, '  ', v_expected, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'ok' or exists (select 1 from public.store_product_display_names where gamepass_id = '20000000-0000-0000-0000-000000000001') then raise exception 'FAIL display clear: %', r; end if;
  raise notice 'ok - display name can be set and cleared';

  -- Wrong game.
  begin
    perform public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004', 'Hijack', 99, 39, null,
      jsonb_build_object('name', 'Other Pass', 'robuxAmount', 99, 'price', 39, 'displayName', null, 'availabilityStatus', 'available', 'isActive', true),
      '00000000-0000-0000-0000-0000000000a1', null);
    raise exception 'FAIL wrong-game edit allowed';
  exception when insufficient_privilege then raise notice 'ok - editing a product through another game is rejected';
  end;
  if (select name from public.gamepasses where id = '20000000-0000-0000-0000-000000000004') <> 'Other Pass' then raise exception 'FAIL wrong-game write'; end if;

  begin
    perform public.store_admin_update_gamepass('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'X', 1, 1, null, null, '00000000-0000-0000-0000-0000000000a1', null);
    raise exception 'FAIL missing expected allowed';
  exception when invalid_parameter_value then raise notice 'ok - an edit without the expected snapshot is rejected';
  end;
end $$;

-- ------------------------------------------------------- archive / restore
do $$
declare r jsonb; v_before integer;
begin
  select count(*) into v_before from public.gamepasses;

  r := public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', true, '00000000-0000-0000-0000-0000000000a1', 'admin@example.test');
  if r ->> 'status' <> 'ok' or (r ->> 'changed')::boolean is not true then raise exception 'FAIL archive: %', r; end if;
  if (select availability_status from public.gamepasses where id = '20000000-0000-0000-0000-000000000001') <> 'hidden' then raise exception 'FAIL not hidden'; end if;
  if exists (select 1 from public.store_gamepasses where id = '20000000-0000-0000-0000-000000000001') then raise exception 'FAIL archived still on storefront'; end if;
  if (select count(*) from public.gamepasses) <> v_before then raise exception 'FAIL archive deleted rows'; end if;
  raise notice 'ok - archive hides the same UUID from the storefront without deleting it';

  if not exists (select 1 from public.orders where id = '30000000-0000-0000-0000-000000000001' and gamepass_id = '20000000-0000-0000-0000-000000000001' and selling_price = 39 and cost = 30.29)
     or not exists (select 1 from public.order_items where gamepass_id = '20000000-0000-0000-0000-000000000001' and gamepass_name = 'Sakura Pass' and selling_price = 39)
  then raise exception 'FAIL order history changed'; end if;
  raise notice 'ok - existing orders and order items still reference the product unchanged';

  if not exists (select 1 from public.product_artwork_overrides where gamepass_id = '20000000-0000-0000-0000-000000000001') then raise exception 'FAIL artwork lost on archive'; end if;
  raise notice 'ok - artwork override survives archive';

  r := public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', true, '00000000-0000-0000-0000-0000000000a1', null);
  if (r ->> 'changed')::boolean is not false then raise exception 'FAIL archive twice: %', r; end if;
  raise notice 'ok - archiving an archived product is a no-op';

  r := public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', false, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'ok' or r -> 'product' ->> 'id' <> '20000000-0000-0000-0000-000000000001' then raise exception 'FAIL restore: %', r; end if;
  if not exists (select 1 from public.store_gamepasses where id = '20000000-0000-0000-0000-000000000001' and availability_status = 'available') then raise exception 'FAIL restore not visible'; end if;
  raise notice 'ok - restore puts the SAME UUID back on the storefront';

  -- Restoring an XOB-inactive row whose name is now used by a visible row.
  r := public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', false, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'conflict' or r -> 'conflict' ->> 'id' <> '20000000-0000-0000-0000-000000000005' then raise exception 'FAIL restore conflict: %', r; end if;
  if (select is_active from public.gamepasses where id = '20000000-0000-0000-0000-000000000003') then raise exception 'FAIL conflicting restore applied'; end if;
  raise notice 'ok - restore refuses to put two same-named products on sale';

  -- Restoring an XOB-inactive row with no conflict reactivates it.
  r := public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000005', true, '00000000-0000-0000-0000-0000000000a1', null);
  r := public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', false, '00000000-0000-0000-0000-0000000000a1', null);
  if r ->> 'status' <> 'ok' or not (select is_active and availability_status = 'available' from public.gamepasses where id = '20000000-0000-0000-0000-000000000003') then raise exception 'FAIL inactive restore: %', r; end if;
  raise notice 'ok - restore reactivates an inactive row in place';

  begin
    perform public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004', true, '00000000-0000-0000-0000-0000000000a1', null);
    raise exception 'FAIL wrong-game archive allowed';
  exception when insufficient_privilege then raise notice 'ok - archiving a product through another game is rejected';
  end;
  if (select availability_status from public.gamepasses where id = '20000000-0000-0000-0000-000000000004') <> 'available' then raise exception 'FAIL wrong-game archive write'; end if;

  begin
    perform public.store_admin_set_gamepass_archived('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-0000000000ff', true, '00000000-0000-0000-0000-0000000000a1', null);
    raise exception 'FAIL missing product archive';
  exception when no_data_found then raise notice 'ok - archiving a nonexistent product is rejected';
  end;
end $$;

-- ------------------------------------------------------------------ audit
do $$
declare v_restore jsonb;
begin
  if (select count(*) from public.storefront_presentation_audit_log where action = 'product_archived') <> 2 then raise exception 'FAIL archive audit count'; end if;
  if (select count(*) from public.storefront_presentation_audit_log where action = 'product_restored') <> 2 then raise exception 'FAIL restore audit count'; end if;
  if (select count(*) from public.storefront_presentation_audit_log where action = 'product_updated') <> 4 then
    raise exception 'FAIL update audit count %', (select count(*) from public.storefront_presentation_audit_log where action = 'product_updated');
  end if;
  select details into v_restore from public.storefront_presentation_audit_log
   where action = 'product_restored' and details ->> 'gamepassId' = '20000000-0000-0000-0000-000000000001';
  if v_restore -> 'before' ->> 'availabilityStatus' <> 'hidden' or v_restore -> 'after' ->> 'availabilityStatus' <> 'available' then raise exception 'FAIL restore audit before/after %', v_restore; end if;
  if exists (select 1 from public.storefront_presentation_audit_log where action like 'product_%' and (admin_user_id is null or created_at is null)) then raise exception 'FAIL audit actor/timestamp'; end if;
  raise notice 'ok - archive/restore/update audited with before/after, actor and timestamp; no-ops not audited';
end $$;

reset role;
do $$ begin raise notice 'PASSED 0039 catalog management'; end $$;
