-- School-defined job roles on top of the three system roles, and who holds each one.
create table if not exists public.school_custom_roles (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 name text not null check (length(btrim(name)) between 2 and 60),
 description text not null default '' check (length(description)<=300),
 base_role text not null check (base_role in ('school_admin','teacher','staff')),
 admin_permissions text[] not null default '{}' check (admin_permissions <@ array['people.read','people.invite','people.manage','academics.read','academics.manage','audit.read']::text[]),
 admissions_permissions text[] not null default '{}' check (admissions_permissions <@ array['admissions.read','admissions.manage','enrollments.manage','guardians.manage']::text[]),
 report_permissions text[] not null default '{}' check (report_permissions <@ array['reports.review','reports.approve','reports.publish']::text[]),
 active boolean not null default true,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index if not exists school_custom_roles_name_uq on public.school_custom_roles(school_id,lower(name)) where active;
create index if not exists school_custom_roles_school_idx on public.school_custom_roles(school_id);

create table if not exists public.school_member_custom_roles (
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 auth_user_id uuid not null references auth.users(id) on delete cascade,
 custom_role_id uuid not null references public.school_custom_roles(id) on delete cascade,
 assigned_by uuid references auth.users(id) on delete set null,
 assigned_at timestamptz not null default now(),
 primary key (school_id,auth_user_id)
);

create table if not exists public.school_invite_custom_roles (
 invite_id uuid primary key references public.school_role_invites(id) on delete cascade,
 school_id uuid not null references public.platform_schools(id) on delete restrict,
 custom_role_id uuid not null references public.school_custom_roles(id) on delete cascade
);

alter table public.school_custom_roles enable row level security;
alter table public.school_member_custom_roles enable row level security;
alter table public.school_invite_custom_roles enable row level security;
revoke all on public.school_custom_roles,public.school_member_custom_roles,public.school_invite_custom_roles from public,anon,authenticated;
grant all on public.school_custom_roles,public.school_member_custom_roles,public.school_invite_custom_roles to service_role;
