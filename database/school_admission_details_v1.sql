-- Admission details: where the child comes from, class applied for, parents, notes and
-- the documents brought (school reports, certificates...). Files live in the private
-- storage bucket "admission-documents" under <school>/<application>/<file>.
alter table public.school_admission_applications
  add column if not exists details jsonb not null default '{}'::jsonb;
do $do$
begin
 if not exists(select 1 from pg_constraint where conname='school_admission_details_shape') then
  alter table public.school_admission_applications add constraint school_admission_details_shape
   check (jsonb_typeof(details)='object' and pg_column_size(details)<=65536);
 end if;
end
$do$;
