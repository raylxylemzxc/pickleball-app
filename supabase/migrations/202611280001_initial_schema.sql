-- Rally's initial schema. Run once in Supabase SQL Editor.
create extension if not exists pgcrypto;
create extension if not exists btree_gist;

create type public.profile_role as enum ('player', 'owner');
create type public.venue_status as enum ('draft', 'published', 'suspended');
create type public.booking_status as enum ('awaiting_payment', 'payment_reported', 'confirmed', 'rejected', 'cancelled', 'completed', 'expired');
create type public.payment_status as enum ('not_required', 'awaiting', 'reported', 'verified', 'rejected', 'refunded');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.profile_role not null default 'player',
  full_name text not null default '',
  phone text,
  phone_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create table public.venues (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  business_name text not null,
  description text not null default '',
  street_address text not null,
  barangay text not null,
  city text not null default 'Cordova',
  province text not null default 'Cebu',
  timezone text not null default 'Asia/Manila',
  status public.venue_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint venue_address_nonempty check (length(trim(street_address)) > 0 and length(trim(barangay)) > 0),
  constraint venue_location_cordova check (city = 'Cordova' and province = 'Cebu')
);

create table public.courts (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete cascade,
  name text not null,
  surface text not null default 'Other',
  setting text not null check (setting in ('indoor', 'outdoor', 'covered_outdoor')),
  hourly_rate_php integer not null check (hourly_rate_php >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, name)
);

-- One recurring weekly schedule belongs to the venue and applies to every court there.
create table public.venue_weekly_hours (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6), -- 0 = Sunday
  opens_at time,
  closes_at time,
  is_closed boolean not null default false,
  unique (venue_id, weekday),
  check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at < closes_at)
  )
);

create table public.court_blocks (
  id uuid primary key default gen_random_uuid(),
  court_id uuid not null references public.courts(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null default 'Unavailable',
  created_at timestamptz not null default now(),
  check (starts_at < ends_at),
  exclude using gist (court_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  court_id uuid not null references public.courts(id) on delete restrict,
  player_id uuid references public.profiles(id) on delete set null,
  guest_name text,
  guest_phone text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  hourly_rate_php integer not null check (hourly_rate_php >= 0),
  total_amount_php integer not null check (total_amount_php >= 0),
  reservation_fee_php integer not null default 0 check (reservation_fee_php >= 0),
  status public.booking_status not null default 'awaiting_payment',
  payment_status public.payment_status not null default 'awaiting',
  payment_reference text,
  payment_reported_at timestamptz,
  owner_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at < ends_at),
  check (total_amount_php = hourly_rate_php * extract(epoch from (ends_at - starts_at))::integer / 3600),
  check (reservation_fee_php <= total_amount_php),
  check (player_id is not null or (guest_name is not null and guest_phone is not null)),
  -- [start,end) allows one booking to begin exactly when another ends.
  -- Pending/reporting/confirmed records hold the slot; rejected/cancelled/expired do not.
  exclude using gist (
    court_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('awaiting_payment', 'payment_reported', 'confirmed'))
);

create index venues_owner_id_idx on public.venues(owner_id);
create index venues_public_idx on public.venues(status, city, province);
create index courts_venue_id_idx on public.courts(venue_id);
create index bookings_court_start_idx on public.bookings(court_id, starts_at);
create index bookings_player_id_idx on public.bookings(player_id);

-- Safe public availability projection; excludes player/contact/payment details.
create view public.public_booking_availability
  with (security_invoker = true, security_barrier = true)
as
select b.court_id, b.starts_at, b.ends_at, b.status
from public.bookings b
join public.courts c on c.id = b.court_id
join public.venues v on v.id = c.venue_id
where v.status = 'published'
  and c.is_active
  and b.status in ('awaiting_payment', 'payment_reported', 'confirmed');

alter table public.profiles enable row level security;
alter table public.venues enable row level security;
alter table public.courts enable row level security;
alter table public.venue_weekly_hours enable row level security;
alter table public.court_blocks enable row level security;
alter table public.bookings enable row level security;

-- Profiles are private; users can read/update their own profile only.
create policy "profile owner reads own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profile owner updates own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Public venue data is available only after publication. Owner contact details stay out of public tables.
create policy "published venues are public" on public.venues
  for select to anon, authenticated using (status = 'published');
create policy "owners read own venues" on public.venues
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "owners create own venues" on public.venues
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "owners update own venues" on public.venues
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "owners delete own venues" on public.venues
  for delete to authenticated using ((select auth.uid()) = owner_id);

create policy "courts at published venues are public" on public.courts
  for select to anon, authenticated using (
    is_active and exists (select 1 from public.venues v where v.id = venue_id and v.status = 'published')
  );
create policy "owners manage own venue courts" on public.courts
  for all to authenticated using (
    exists (select 1 from public.venues v where v.id = venue_id and v.owner_id = (select auth.uid())
      and v.status <> 'suspended')
  ) with check (
    exists (select 1 from public.venues v where v.id = venue_id and v.owner_id = (select auth.uid())
      and v.status <> 'suspended')
  );

create policy "hours at published venues are public" on public.venue_weekly_hours
  for select to anon, authenticated using (
    exists (select 1 from public.venues v where v.id = venue_id and v.status = 'published')
  );
create policy "owners manage own weekly hours" on public.venue_weekly_hours
  for all to authenticated using (
    exists (select 1 from public.venues v where v.id = venue_id and v.owner_id = (select auth.uid()))
  ) with check (
    exists (select 1 from public.venues v where v.id = venue_id and v.owner_id = (select auth.uid()))
  );

create policy "blocks at published venues are public" on public.court_blocks
  for select to anon, authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and c.is_active and v.status = 'published')
  );
create policy "owners manage own court blocks" on public.court_blocks
  for all to authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and v.owner_id = (select auth.uid()))
  ) with check (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and v.owner_id = (select auth.uid()))
  );

-- Public availability needs time/status only; booking rows include guest contact and owner notes.
-- Therefore no anonymous booking read policy is created.
create policy "players read own bookings" on public.bookings
  for select to authenticated using ((select auth.uid()) = player_id);
create policy "venue owners read bookings" on public.bookings
  for select to authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and v.owner_id = (select auth.uid()))
  );
create policy "public reads active booking times only" on public.bookings
  for select to anon, authenticated using (
    status in ('awaiting_payment', 'payment_reported', 'confirmed')
    and exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and c.is_active and v.status = 'published')
  );

-- MVP: authenticated players may submit their own reservation requests. Status, price, and
-- payment approval transitions are intentionally server-controlled and get dedicated RPCs/actions later.
create policy "verified players create booking requests" on public.bookings
  for insert to authenticated with check (
    (select auth.uid()) = player_id
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.phone_verified_at is not null)
    and status = 'awaiting_payment'
    and payment_status = 'awaiting'
    and exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and c.is_active and v.status = 'published')
  );

grant usage on schema public to anon, authenticated;
grant select on public.venues, public.courts, public.venue_weekly_hours, public.court_blocks to anon, authenticated;
grant select, insert, update, delete on public.venues, public.courts, public.venue_weekly_hours, public.court_blocks to authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
revoke all on public.bookings from anon, authenticated;
grant select (court_id, starts_at, ends_at, status) on public.bookings to anon, authenticated;
grant insert (court_id, player_id, starts_at, ends_at, hourly_rate_php, total_amount_php, reservation_fee_php, status, payment_status) on public.bookings to authenticated;
grant select on public.public_booking_availability to anon, authenticated;

