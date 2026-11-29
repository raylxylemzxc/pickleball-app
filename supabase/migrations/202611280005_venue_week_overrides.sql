-- Weekly schedule exceptions for one venue and one calendar week (Sunday-Saturday).
create table public.venue_weekly_overrides (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete cascade,
  week_start date not null,
  weekday smallint not null check (weekday between 0 and 6), -- 0 = Sunday
  opens_at time,
  closes_at time,
  is_closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, week_start, weekday),
  check (extract(dow from week_start) = 0),
  check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  )
);

create index venue_weekly_overrides_range_idx on public.venue_weekly_overrides(venue_id, week_start);
alter table public.venue_weekly_overrides enable row level security;

create policy "weekly overrides at published venues are public" on public.venue_weekly_overrides
  for select to anon, authenticated using (
    exists (select 1 from public.venues v where v.id = venue_id and v.status = 'published')
  );
create policy "owners manage own weekly overrides" on public.venue_weekly_overrides
  for all to authenticated using (
    exists (select 1 from public.venues v where v.id = venue_id and v.owner_id = (select auth.uid()))
  ) with check (
    exists (select 1 from public.venues v where v.id = venue_id and v.owner_id = (select auth.uid()))
  );

grant select on public.venue_weekly_overrides to anon, authenticated;
grant insert, update, delete on public.venue_weekly_overrides to authenticated;
