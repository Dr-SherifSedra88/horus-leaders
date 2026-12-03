-- Link existing library resources to training sessions without copying files.
create table if not exists public.session_library_links (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  library_item_id uuid not null references public.library_items(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (session_id, library_item_id)
);

alter table public.session_library_links enable row level security;
revoke all on table public.session_library_links from anon;
grant select, insert, delete on table public.session_library_links to authenticated;

drop policy if exists session_library_links_select_accessible on public.session_library_links;
create policy session_library_links_select_accessible on public.session_library_links
for select to authenticated
using (
  exists (
    select 1 from public.sessions s
    where s.id = session_id
      and ((select public.horus_is_staff()) or (select public.horus_is_enrolled(s.cohort_id)))
  )
);

drop policy if exists session_library_links_staff_insert on public.session_library_links;
create policy session_library_links_staff_insert on public.session_library_links
for insert to authenticated
with check (
  (select public.horus_is_staff())
  and exists (
    select 1 from public.sessions s where s.id = session_id
  )
  and exists (
    select 1 from public.library_items li where li.id = library_item_id
  )
);

drop policy if exists session_library_links_staff_delete on public.session_library_links;
create policy session_library_links_staff_delete on public.session_library_links
for delete to authenticated
using ((select public.horus_is_staff()));
