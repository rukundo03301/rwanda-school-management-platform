-- Each school can have its own web address: <subdomain>.sfkgsn.com
-- The platform owner sets it; it is unique and cannot use reserved names.
alter table public.platform_schools add column if not exists subdomain text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='platform_schools_subdomain_format') then
    alter table public.platform_schools add constraint platform_schools_subdomain_format
      check (subdomain is null or (subdomain ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$'
        and subdomain not in ('www','umurage','test','mail','api','app','admin','platform','static','assets','cdn','smtp','email','support','help','status','docs','blog','dev','staging')));
  end if;
end $$;
create unique index if not exists platform_schools_subdomain_key on public.platform_schools(subdomain) where subdomain is not null;
update public.platform_schools set subdomain='stfrancis' where school_code='RW-SCH-000006' and subdomain is null;
update public.platform_schools set subdomain='remezo' where school_code='RW-SCH-000004' and subdomain is null;
