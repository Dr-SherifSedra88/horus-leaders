-- Horus Leaders: monthly spiritual mass attendance
-- Apply only after reviewing this script in Supabase SQL Editor.
-- This module uses its own report helper and does not replace platform-wide role helpers.
-- The application already supports the super_admin role; align the initial schema enum with it.
alter type public.app_role add value if not exists 'super_admin';

create or replace function public.horus_spiritual_can_view_reports()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role::text in ('admin', 'super_admin')
  );
$$;

revoke all on function public.horus_spiritual_can_view_reports() from public, anon;
grant execute on function public.horus_spiritual_can_view_reports() to authenticated;

create table if not exists public.spiritual_mass_attendance (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid not null references public.cohorts(id) on delete cascade,
  trainee_id uuid not null references public.profiles(id) on delete cascade,
  month_number integer not null check (month_number between 1 and 12),
  attended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cohort_id, trainee_id, month_number)
);

alter table public.spiritual_mass_attendance enable row level security;
revoke all on table public.spiritual_mass_attendance from anon;
grant select, insert, update on table public.spiritual_mass_attendance to authenticated;
grant select on table public.profiles, public.enrollments, public.cohorts to authenticated;

-- Admin and Super Admin can read the minimum source records needed for this report.
-- These are additive policies; existing platform policies and role helpers stay untouched.
drop policy if exists spiritual_reports_admin_read_profiles on public.profiles;
create policy spiritual_reports_admin_read_profiles on public.profiles
for select to authenticated
using ((select public.horus_spiritual_can_view_reports()));

drop policy if exists spiritual_reports_admin_read_enrollments on public.enrollments;
create policy spiritual_reports_admin_read_enrollments on public.enrollments
for select to authenticated
using ((select public.horus_spiritual_can_view_reports()));

drop policy if exists spiritual_reports_admin_read_cohorts on public.cohorts;
create policy spiritual_reports_admin_read_cohorts on public.cohorts
for select to authenticated
using ((select public.horus_spiritual_can_view_reports()));

drop policy if exists spiritual_mass_select_own_or_admin on public.spiritual_mass_attendance;
drop policy if exists spiritual_mass_select_own_or_staff on public.spiritual_mass_attendance;
create policy spiritual_mass_select_own_or_admin on public.spiritual_mass_attendance
for select to authenticated
using (
  trainee_id = (select auth.uid())
  or (select public.horus_spiritual_can_view_reports())
);

drop policy if exists spiritual_mass_insert_own on public.spiritual_mass_attendance;
create policy spiritual_mass_insert_own on public.spiritual_mass_attendance
for insert to authenticated
with check (
  trainee_id = (select auth.uid())
  and (select public.horus_is_enrolled(cohort_id))
);

drop policy if exists spiritual_mass_update_own on public.spiritual_mass_attendance;
create policy spiritual_mass_update_own on public.spiritual_mass_attendance
for update to authenticated
using (
  trainee_id = (select auth.uid())
  and (select public.horus_is_enrolled(cohort_id))
)
with check (
  trainee_id = (select auth.uid())
  and (select public.horus_is_enrolled(cohort_id))
);

-- Refresh PostgREST's schema cache so the new table is available to the app.
notify pgrst, 'reload schema';
