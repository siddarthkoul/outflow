begin;

-- Each row is one independently editable collection item. A null payload is
-- a deletion marker so offline devices can learn about deleted items.
create table if not exists public.outflow_sync_items (
  owner_id uuid not null references auth.users(id) on delete cascade,
  item_key text not null check (length(item_key) between 3 and 240),
  collection text not null check (collection in (
    'transaction', 'category', 'budget', 'goal', 'contribution',
    'recurring', 'setting', 'dashboard'
  )),
  payload jsonb check (payload is null or jsonb_typeof(payload) = 'object'),
  primary key (owner_id, item_key),
  check (split_part(item_key, ':', 1) = collection)
);

alter table public.outflow_sync_items enable row level security;

revoke all on table public.outflow_sync_items from public, anon, authenticated;
grant select, insert, update on table public.outflow_sync_items to authenticated;

drop policy if exists outflow_read_own on public.outflow_sync_items;
create policy outflow_read_own on public.outflow_sync_items
  for select to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists outflow_insert_own on public.outflow_sync_items;
create policy outflow_insert_own on public.outflow_sync_items
  for insert to authenticated with check ((select auth.uid()) = owner_id);

drop policy if exists outflow_update_own on public.outflow_sync_items;
create policy outflow_update_own on public.outflow_sync_items
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

commit;
