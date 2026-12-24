begin;

create table if not exists public.user_activity (
  user_id uuid primary key references auth.users (id) on delete cascade,
  first_active_at timestamptz not null,
  last_active_at timestamptz not null,
  check (last_active_at >= first_active_at)
);

create table if not exists public.user_daily_activity (
  user_id uuid not null references auth.users (id) on delete cascade,
  active_day date not null,
  primary key (user_id, active_day)
);

alter table public.user_activity enable row level security;
alter table public.user_daily_activity enable row level security;
revoke all on public.user_activity, public.user_daily_activity from public, anon, authenticated;

-- The only browser entry point. There is no caller-supplied user or time.
create or replace function public.record_outflow_activity()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  active_at timestamptz := statement_timestamp();
begin
  if caller_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  insert into public.user_activity as existing (user_id, first_active_at, last_active_at)
  values (caller_id, active_at, active_at)
  on conflict (user_id) do update set last_active_at = excluded.last_active_at
    where existing.last_active_at <= excluded.last_active_at - interval '5 minutes';

  if found then
    insert into public.user_daily_activity (user_id, active_day)
    values (caller_id, (active_at at time zone 'UTC')::date)
    on conflict (user_id, active_day) do nothing;
  end if;
end;
$$;

revoke all on function public.record_outflow_activity() from public, anon, authenticated;
grant execute on function public.record_outflow_activity() to authenticated;

commit;
