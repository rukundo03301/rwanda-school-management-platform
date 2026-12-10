-- school_custom_roles_manifest_v1
--
-- Run right after school_custom_roles_v1.sql. Those three tables carry a school_id, and the demo-tenant
-- purge refuses to run while any school_id table is missing from platform_tenant_scope_manifest().
-- This appends them to the manifest, keeping every existing entry and its order. Safe to run twice.
do $do$
declare cur text[] := public.platform_tenant_scope_manifest(); nw text[] := cur; t text;
begin
 foreach t in array array['school_custom_roles','school_member_custom_roles','school_invite_custom_roles'] loop
  if not t = any(nw) then nw := nw || t; end if;
 end loop;
 if nw is distinct from cur then
  execute format($f$create or replace function public.platform_tenant_scope_manifest() returns text[]
   language sql immutable set search_path to 'pg_catalog','public' as $b$select %L::text[]$b$$f$, nw);
 end if;
end $do$;
