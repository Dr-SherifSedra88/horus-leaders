-- Horus Leaders: shared training library storage
-- Run in Supabase SQL Editor after schema.sql and policies.sql.
alter table public.library_items add column if not exists mime_type text;
alter table public.library_items add column if not exists file_size bigint;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('library-files','library-files',false,20971520,array[
'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
'text/plain','text/csv','image/jpeg','image/png','image/webp','image/gif'
])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "library_files_staff_upload" on storage.objects;
create policy "library_files_staff_upload" on storage.objects for insert to authenticated
with check(bucket_id='library-files' and (select public.horus_is_staff()));

drop policy if exists "library_files_read_accessible" on storage.objects;
create policy "library_files_read_accessible" on storage.objects for select to authenticated
using(bucket_id='library-files' and exists(
 select 1 from public.library_items li
 where li.file_path=name and (
  (select public.horus_is_staff()) or
  (li.published=true and (li.is_core=true or (li.cohort_id is not null and (select public.horus_is_enrolled(li.cohort_id)))))
 )
));

drop policy if exists "library_files_staff_update" on storage.objects;
create policy "library_files_staff_update" on storage.objects for update to authenticated
using(bucket_id='library-files' and (select public.horus_is_staff()))
with check(bucket_id='library-files' and (select public.horus_is_staff()));

drop policy if exists "library_files_staff_delete" on storage.objects;
create policy "library_files_staff_delete" on storage.objects for delete to authenticated
using(bucket_id='library-files' and (select public.horus_is_staff()));

grant select,insert,update,delete on public.library_items to authenticated;
