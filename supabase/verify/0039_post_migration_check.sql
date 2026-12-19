-- 0039 post-migration check. READ-ONLY. Run in the Supabase SQL editor after
-- supabase/migrations/0039_store_admin_catalog_management.sql.
--
-- Expected:
--   1. Three functions, security_definer = true, settings contain
--      search_path=pg_catalog, pg_temp; anon/authenticated cannot execute,
--      service_role can.
--   2. The audit action constraint lists the four product_* actions.
--   3. No product_* audit rows until an admin uses /admin/catalog.

select p.proname,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_can_execute,
       p.prosecdef as security_definer,
       p.proconfig as settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('store_admin_create_gamepass', 'store_admin_update_gamepass', 'store_admin_set_gamepass_archived')
order by p.proname;

select pg_get_constraintdef(oid) as audit_actions
from pg_constraint
where conname = 'storefront_presentation_audit_log_action_check';

select action, count(*)
from public.storefront_presentation_audit_log
where action like 'product_%'
group by action;
