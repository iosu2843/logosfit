create or replace function private.capture_app_state_backup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then
    return new;
  end if;

  insert into public.app_state_backups (user_id, data, source_updated_at)
  values (new.user_id, new.data, coalesce(new.updated_at, pg_catalog.now()));

  delete from public.app_state_backups b
  where b.user_id = new.user_id
    and b.id in (
      select recent.id
      from public.app_state_backups recent
      where recent.user_id = new.user_id
      order by recent.created_at desc, recent.id desc
      offset 5
    );

  return new;
end;
$$;

create or replace function private.retain_latest_app_state_backups()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.app_state_backups b
  where b.user_id = new.user_id
    and b.id in (
      select recent.id
      from public.app_state_backups recent
      where recent.user_id = new.user_id
      order by recent.created_at desc, recent.id desc
      offset 5
    );
  return new;
end;
$$;

-- Backfill only accounts with no snapshot yet, preserving the current app state.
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