-- Rollback for 0039_store_admin_catalog_management.sql.
--
-- Removes the admin catalog RPCs and the product audit actions. It never
-- touches public.gamepasses: products created,
-- edited, archived or restored through /admin/catalog keep their rows and
-- UUIDs exactly as they are.
--
-- Refuses to run while product audit entries exist, so audit history is
-- never deleted silently. To roll back anyway, export those rows first and
-- delete them explicitly.

begin;

do $$
begin
  if exists (
    select 1 from public.storefront_presentation_audit_log
    where action in ('product_created', 'product_updated', 'product_archived', 'product_restored')
  ) then
    raise exception '0039 rollback refused: product audit entries exist in storefront_presentation_audit_log';
  end if;
end $$;

drop function if exists public.store_admin_set_gamepass_archived(uuid, uuid, boolean, uuid, text);
drop function if exists public.store_admin_update_gamepass(uuid, uuid, text, integer, numeric, text, jsonb, uuid, text);
drop function if exists public.store_admin_create_gamepass(uuid, text, integer, numeric, text, uuid, text);
drop function if exists public.store_catalog_apply_display_name(uuid, uuid, text, text, uuid);
drop function if exists public.store_catalog_validate_fields(text, integer, numeric, text);
drop function if exists public.store_catalog_find_duplicate(uuid, uuid, text[], boolean);
drop function if exists public.store_catalog_product_json(uuid);
drop function if exists public.store_catalog_assert_admin(uuid);
drop function if exists public.store_catalog_name_key(text);
drop function if exists public.store_catalog_clean_name(text);

drop index if exists public.storefront_presentation_audit_log_product_idx;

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
      'reset_game_card_accent'
    )
  );

commit;
