begin;

-- An account has at most one successor for each cycle, including the first
-- successor of its legacy monthly budget. Old clients ignore these budget rows.
create unique index if not exists outflow_budget_cycle_successor
  on public.outflow_sync_items (owner_id, (payload ->> 'previousId'))
  where item_key like 'budget:cycle/%' and payload is not null;

create or replace function public.outflow_validate_budget_cycle()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  prior jsonb;
begin
  if tg_op = 'UPDATE' and old.item_key like 'budget:cycle/%' then
    if new is distinct from old then
      raise exception 'A budget cycle boundary is immutable' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.item_key not like 'budget:cycle/%' then return new; end if;

  if new.payload is null or
    (new.payload ->> 'id') is distinct from substring(new.item_key from 14) or
    coalesce(new.payload ->> 'id', '') !~ '^[a-f0-9-]{36}$' or
    coalesce(new.payload ->> 'previousId', '') !~ '^(legacy|[a-f0-9-]{36})$' or
    coalesce(new.payload ->> 'startDay', '') !~ '^\d{4}-\d{2}-\d{2}$' or
    coalesce(new.payload ->> 'startAt', '') !~ '^[0-9]{1,16}$' or
    coalesce(new.payload ->> 'amount', '') !~ '^[0-9]{1,16}$' or
    coalesce(new.payload ->> 'carry', '') !~ '^[0-9]{1,16}$' or
    coalesce(new.payload ->> 'currency', '') !~ '^[A-Z]{3}$' then
    raise exception 'Invalid budget cycle' using errcode = '23514';
  end if;

  if new.payload ->> 'previousId' <> 'legacy' then
    select payload into prior from public.outflow_sync_items
      where owner_id = new.owner_id and item_key = 'budget:cycle/' || (new.payload ->> 'previousId');
    if prior is null or
      ((new.payload ->> 'startDay')::date, (new.payload ->> 'startAt')::bigint) <=
      ((prior ->> 'startDay')::date, (prior ->> 'startAt')::bigint) then
      raise exception 'The new cycle must start after its predecessor' using errcode = '23514';
    end if;
  end if;
  perform (new.payload ->> 'startDay')::date;
  return new;
end;
$$;

drop trigger if exists outflow_validate_budget_cycle on public.outflow_sync_items;
create trigger outflow_validate_budget_cycle before insert or update on public.outflow_sync_items
  for each row execute function public.outflow_validate_budget_cycle();

create or replace function public.start_outflow_budget_cycle(cycle jsonb)
returns void language sql security invoker set search_path = '' as $$
  insert into public.outflow_sync_items (owner_id, item_key, collection, payload)
  values ((select auth.uid()), 'budget:cycle/' || (cycle ->> 'id'), 'budget', cycle);
  insert into public.outflow_sync_items (owner_id, item_key, collection, payload)
  values
    ((select auth.uid()), 'setting:totalDays', 'setting', '{"value":"cycle"}'::jsonb),
    ((select auth.uid()), 'setting:days', 'setting', '{"value":"cycle"}'::jsonb)
  on conflict (owner_id, item_key) do update set payload = excluded.payload;
$$;
revoke all on function public.start_outflow_budget_cycle(jsonb) from public, anon;
grant execute on function public.start_outflow_budget_cycle(jsonb) to authenticated;

commit;
