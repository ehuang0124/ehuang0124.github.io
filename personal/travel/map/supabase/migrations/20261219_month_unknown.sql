-- Stamp Atlas · visits whose month the traveller doesn't remember.
--
-- Run this file (or the whole ../setup.sql, which is idempotent) in
-- Supabase → SQL Editor → New query → Run. Safe to run more than once.
--
-- A visit month is stored as the 1st of that month. A year-only visit is
-- stored as January 2nd of its year, so it never collides with a January
-- stamp and the (user_id, place_key, visit_month) key stays unchanged.
-- Existing stamps are not touched.

alter table public.stamps drop constraint if exists stamps_visit_month_check;
alter table public.stamps add constraint stamps_visit_month_check
  check (extract(day from visit_month) = 1 or (extract(month from visit_month) = 1 and extract(day from visit_month) = 2));

create or replace function public.atlas_guard_stamp()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_companion uuid;
begin
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'a stamp cannot change owner' using errcode = '42501';
  end if;

  -- A remembered month must not be after this month; a year-only visit
  -- (stored as January 2nd) must not be after this year.
  if (extract(day from new.visit_month) = 1 and new.visit_month > date_trunc('month', now())::date)
     or extract(year from new.visit_month) > extract(year from now()) then
    raise exception 'a stamp cannot be in the future' using errcode = '22007';
  end if;

  for v_companion in select unnest(coalesce(new.companions, '{}'::uuid[])) loop
    if v_companion = new.user_id then
      raise exception 'a traveller cannot be their own companion' using errcode = '23514';
    end if;
    -- Only companions being added now are checked; an existing tag is untouched.
    if tg_op = 'UPDATE' and v_companion = any(coalesce(old.companions, '{}'::uuid[])) then
      continue;
    end if;
    if not exists (select 1 from public.profiles where id = v_companion) then
      raise exception 'companions must be approved travellers' using errcode = '23514';
    end if;
    if exists (select 1 from public.profiles where id = v_companion and discoverable = false) then
      raise exception 'this traveller does not allow being tagged' using errcode = '23514';
    end if;
  end loop;

  return new;
end;
$$;
