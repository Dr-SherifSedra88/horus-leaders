-- Horus Leaders: monthly spiritual mass attendance
-- Run once in Supabase SQL Editor before using the Spiritual Follow-up section.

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

drop policy if exists spiritual_mass_select_own_or_staff on public.spiritual_mass_attendance;
create policy spiritual_mass_select_own_or_staff on public.spiritual_mass_attendance
for select to authenticated
using (trainee_id = (select auth.uid()) or (select public.horus_is_staff()));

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
