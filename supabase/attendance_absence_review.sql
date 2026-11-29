-- Horus Leaders: every trainee-submitted absence notification enters admin review.
-- Run once in the Supabase SQL Editor AFTER attendance_workflow.sql. Review before running.
--
-- Replaces ONLY the function public.horus_submit_absence (same signature, so existing
-- grants and the client call are unchanged). It does not touch tables, columns, policies,
-- constraints, or any existing attendance rows.
--
-- Behaviour:
--   * All four cases (ordinary / emergency, with / without a reason) are stored as
--     status = 'pending_excuse', excuse_status = 'pending'. A blank reason never
--     turns a notification into 'absent'; an admin approves it ('excused') or rejects it ('absent').
--   * source = 'self'; excuse_emergency = false (ordinary) or true (emergency);
--     excuse_reason / note = the submitted text, or NULL when blank.
--   * Ordinary reports are accepted only before the session starts.
--     Emergency reports are accepted after the start (as before, they are not blocked before it).
--   * Enrollment validation and duplicate-record protection are unchanged.

create or replace function public.horus_submit_absence(_session_id uuid, _reason text default null, _emergency boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_cohort uuid;
  v_starts_at timestamptz;
  v_reason text := nullif(btrim(coalesce(_reason, '')), '');
  v_id uuid;
  v_now timestamptz := now();
begin
  if v_user is null then raise exception 'يجب تسجيل الدخول أولاً'; end if;

  select s.cohort_id, s.starts_at into v_cohort, v_starts_at
  from public.sessions s where s.id = _session_id;
  if not found then raise exception 'اللقاء غير موجود'; end if;
  if not exists (select 1 from public.enrollments e where e.cohort_id = v_cohort and e.trainee_id = v_user) then
    raise exception 'هذا اللقاء غير مرتبط بحسابك';
  end if;
  if v_now >= v_starts_at and not coalesce(_emergency, false) then
    raise exception 'بعد بداية اللقاء، لا يمكن تقديم بلاغ إلا في حالة طارئة';
  end if;

  insert into public.attendance
    (session_id, trainee_id, status, note, excuse_reason, excuse_emergency, excuse_status,
     recorded_by, recorded_at, source)
  values
    (_session_id, v_user, 'pending_excuse', v_reason, v_reason, coalesce(_emergency, false), 'pending',
     v_user, v_now, 'self')
  returning id into v_id;
  return v_id;
exception
  when unique_violation then
    raise exception 'تم تسجيل حالة لهذا اللقاء بالفعل، ولا يمكن تكرار التسجيل';
end;
$$;

revoke all on function public.horus_submit_absence(uuid, text, boolean) from public, anon;
grant execute on function public.horus_submit_absence(uuid, text, boolean) to authenticated;
