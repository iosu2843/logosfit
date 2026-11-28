grant insert on public.app_state_backups to authenticated;

drop policy if exists "Users create their own backups" on public.app_state_backups;
create policy "Users create their own backups"
  on public.app_state_backups for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create or replace function private.retain_latest_app_state_backups()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.app_state_backups b
  where b.user_id = new.user_id
    and b.id not in (
      select recent.id
      from public.app_state_backups recent
      where recent.user_id = new.user_id
      order by recent.created_at desc, recent.id desc
      offset 5
    );
  return new;
end;
$$;

revoke all on function private.retain_latest_app_state_backups() from public, anon, authenticated;

drop trigger if exists app_state_backups_retain_five on public.app_state_backups;
create trigger app_state_backups_retain_five
  after insert on public.app_state_backups
  for each row execute function private.retain_latest_app_state_backups();

-- Backfill only accounts with no snapshot yet. This copies current rows into
-- the backup table without modifying app_state.
insert into public.app_state_backups (user_id, data, source_updated_at)
select u.id,
       coalesce(s.data, '{"updatedAt":0,"items":{}}'::jsonb),
       coalesce(s.updated_at, u.created_at, pg_catalog.now())
from auth.users u
left join public.app_state s on s.user_id = u.id
where not exists (
  select 1
  from public.app_state_backups b
  where b.user_id = u.id
);