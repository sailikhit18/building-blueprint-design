begin;
alter table public.projects drop constraint if exists projects_score_check,
  drop constraint if exists projects_checks_check,
  add constraint projects_score_check check (score between 0 and 9),
  add constraint projects_checks_check check (checks between 0 and 9);
grant select, insert, update, delete on public.projects to authenticated;
grant select on public.projects to anon; -- RLS hides every row from guests
grant select, update on public.profiles to authenticated;
grant select on public.ai_usage to authenticated;
alter table public.ai_usage add column if not exists provider text;
revoke execute on function public.use_ai_quota(text, integer) from authenticated;
create or replace function public.use_qwen_quota(p_task text, p_limit integer default 100)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := auth.uid();
  used integer;
begin
  if uid is null then return false; end if;
  if p_task is null or p_task not in ('brief','command','repair','explain') then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text, 0));
  select count(*) into used from public.ai_usage where user_id = uid and created_at > now() - interval '24 hours';
  if used >= least(greatest(coalesce(p_limit, 100), 1), 1000) then return false; end if;
  insert into public.ai_usage (user_id, task, provider) values (uid, p_task, 'qwen');
  return true;
end $$;
revoke all on function public.use_qwen_quota(text, integer) from public, anon;
grant execute on function public.use_qwen_quota(text, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
