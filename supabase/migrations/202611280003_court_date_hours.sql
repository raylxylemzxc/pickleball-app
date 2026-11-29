-- Per-court date overrides. When no row exists, the venue's weekly hours apply.
create table public.court_date_hours (
  id uuid primary key default gen_random_uuid(),
  court_id uuid not null references public.courts(id) on delete cascade,
  service_date date not null,
  opens_at time,
  closes_at time,
  is_closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (court_id, service_date),
  check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at < closes_at)
  )
);

create index court_date_hours_date_idx on public.court_date_hours(service_date, court_id);
alter table public.court_date_hours enable row level security;

create policy "date hours at published courts are public" on public.court_date_hours
  for select to anon, authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and c.is_active and v.status = 'published')
  );
create policy "owners manage own court date hours" on public.court_date_hours
  for all to authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and v.owner_id = (select auth.uid()))
  ) with check (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and v.owner_id = (select auth.uid()))
  );

grant select on public.court_date_hours to anon, authenticated;
grant insert, update, delete on public.court_date_hours to authenticated;
