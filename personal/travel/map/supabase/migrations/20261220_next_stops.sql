-- Stamp Atlas · 下一站: up to ten places a traveller wants to visit next.
--
-- Run this file (or the whole ../setup.sql, which is idempotent) in
-- Supabase → SQL Editor → New query → Run. Safe to run more than once.
--
-- One row per traveller holds the list in order. Only that traveller can read
-- or change it. No existing table or record is touched.

create or replace function public.atlas_valid_next_stops(p_places text[])
returns boolean
language sql
immutable
as $$
  select cardinality(p_places) <= 10
     and not exists (select 1 from unnest(p_places) as k where k is null or char_length(k) not between 1 and 120)
     and cardinality(p_places) = (select count(distinct k) from unnest(p_places) as k);
$$;

create table if not exists public.next_stops (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  places     text[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.next_stops drop constraint if exists next_stops_places_check;
alter table public.next_stops add constraint next_stops_places_check
  check (public.atlas_valid_next_stops(places));

alter table public.next_stops enable row level security;
revoke all on table public.next_stops from anon;
grant select, insert, update, delete on table public.next_stops to authenticated;

drop policy if exists "own next stops read" on public.next_stops;
create policy "own next stops read"
  on public.next_stops for select
  to authenticated
  using (auth.uid() = user_id and public.atlas_is_traveller());

drop policy if exists "own next stops insert" on public.next_stops;
create policy "own next stops insert"
  on public.next_stops for insert
  to authenticated
  with check (auth.uid() = user_id and public.atlas_is_traveller());

drop policy if exists "own next stops update" on public.next_stops;
create policy "own next stops update"
  on public.next_stops for update
  to authenticated
  using (auth.uid() = user_id and public.atlas_is_traveller())
  with check (auth.uid() = user_id and public.atlas_is_traveller());

drop policy if exists "own next stops delete" on public.next_stops;
create policy "own next stops delete"
  on public.next_stops for delete
  to authenticated
  using (auth.uid() = user_id and public.atlas_is_traveller());

notify pgrst, 'reload schema';
