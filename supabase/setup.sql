-- ===== 202611280001_initial_schema.sql =====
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

-- ===== 202611280002_owner_mode.sql =====
-- Allow a player account to enable owner mode only by creating its owner profile.
alter table public.profiles
  add column if not exists owner_enabled boolean not null default false;

update public.profiles p
set owner_enabled = true
where p.role = 'owner'
  or exists (select 1 from public.venues v where v.owner_id = p.id);

create function public.enable_owner_mode()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'You must be signed in to enable owner mode.';
  end if;

  update public.profiles
  set owner_enabled = true, role = 'owner', updated_at = now()
  where id = current_user_id;

  if not found then
    raise exception 'Your profile could not be found.';
  end if;
end;
$$;

revoke all on function public.enable_owner_mode() from public, anon;
grant execute on function public.enable_owner_mode() to authenticated;

create function public.set_active_profile_role(next_role public.profile_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'You must be signed in to switch account mode.';
  end if;

  if next_role = 'owner' and not exists (
    select 1 from public.profiles p where p.id = current_user_id and p.owner_enabled
  ) then
    raise exception 'Enable owner mode first by setting up your venue.';
  end if;

  update public.profiles
  set role = next_role, updated_at = now()
  where id = current_user_id;
end;
$$;

revoke all on function public.set_active_profile_role(public.profile_role) from public, anon;
grant execute on function public.set_active_profile_role(public.profile_role) to authenticated;

-- ===== 202611280003_court_date_hours.sql =====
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

-- ===== 202611280004_overnight_hours.sql =====
-- A closing time earlier than opening time means the venue closes the following day.
alter table public.venue_weekly_hours
  drop constraint if exists venue_weekly_hours_check;
alter table public.venue_weekly_hours
  add constraint venue_weekly_hours_valid_range check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  );

alter table public.court_date_hours
  drop constraint if exists court_date_hours_check;
alter table public.court_date_hours
  add constraint court_date_hours_valid_range check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  );

-- ===== 202611280005_venue_week_overrides.sql =====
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

-- ===== 202611280006_remove_court_date_hours.sql =====
-- Date-specific court scheduling was removed in favor of regular and week-based schedules.
drop table if exists public.court_date_hours;

-- ===== 202611280007_weekly_schedule_repeat_option.sql =====
-- Weekly schedules are one-time by default. Owners can explicitly opt into recurrence.
alter table public.venues
  add column if not exists schedule_repeats_weekly boolean not null default false;

-- Preserve existing venues' published hours for the current week as a one-time schedule.
insert into public.venue_weekly_overrides (venue_id, week_start, weekday, opens_at, closes_at, is_closed)
select
  hours.venue_id,
  (date_trunc('week', (now() at time zone 'Asia/Manila')::date + 1)::date - 1),
  hours.weekday,
  hours.opens_at,
  hours.closes_at,
  hours.is_closed
from public.venue_weekly_hours as hours
on conflict (venue_id, week_start, weekday) do nothing;

-- ===== 202611280008_owner_application_verification.sql =====
-- Owner access now requires application review. New accounts remain players.
-- Existing owner access is reset so every owner is approved through this process.
update public.profiles
set owner_enabled = false,
    role = 'player'::public.profile_role,
    updated_at = now();

alter table public.profiles alter column role set default 'player'::public.profile_role;

create table public.owner_applications (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  full_name text not null,
  phone text not null,
  business_name text not null,
  street_address text not null,
  barangay text not null,
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewer_note text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint owner_application_required_fields check (
    length(trim(full_name)) > 0 and length(trim(phone)) > 0 and
    length(trim(business_name)) > 0 and length(trim(street_address)) > 0 and
    length(trim(barangay)) > 0
  )
);

alter table public.owner_applications enable row level security;
create policy "applicants read their own application" on public.owner_applications
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.owner_applications from anon, authenticated;
grant select on public.owner_applications to authenticated;

create or replace function public.submit_owner_application(
  p_full_name text,
  p_phone text,
  p_business_name text,
  p_street_address text,
  p_barangay text,
  p_notes text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  applicant_id uuid := auth.uid();
begin
  if applicant_id is null then
    raise exception 'Sign in before applying for owner access.';
  end if;
  if exists (select 1 from public.profiles p where p.id = applicant_id and p.owner_enabled) then
    raise exception 'This account already has owner access.';
  end if;
  if coalesce(length(trim(p_full_name)), 0) = 0 or coalesce(length(trim(p_phone)), 0) = 0
    or coalesce(length(trim(p_business_name)), 0) = 0 or coalesce(length(trim(p_street_address)), 0) = 0
    or coalesce(length(trim(p_barangay)), 0) = 0 then
    raise exception 'Complete all required application fields.';
  end if;

  insert into public.owner_applications (user_id, full_name, phone, business_name, street_address, barangay, notes)
  values (applicant_id, trim(p_full_name), trim(p_phone), trim(p_business_name), trim(p_street_address), trim(p_barangay), coalesce(trim(p_notes), ''))
  on conflict (user_id) do update
    set full_name = excluded.full_name,
        phone = excluded.phone,
        business_name = excluded.business_name,
        street_address = excluded.street_address,
        barangay = excluded.barangay,
        notes = excluded.notes,
        status = 'pending',
        reviewer_note = null,
        submitted_at = now(),
        reviewed_at = null
    where public.owner_applications.status = 'rejected';

  if not found then
    raise exception 'An application is already pending or this account has already been reviewed.';
  end if;

  update public.profiles
  set full_name = trim(p_full_name), phone = trim(p_phone), updated_at = now()
  where id = applicant_id;
end;
$$;

revoke all on function public.submit_owner_application(text, text, text, text, text, text) from public, anon;
grant execute on function public.submit_owner_application(text, text, text, text, text, text) to authenticated;

-- Remove the old RPC that allowed any signed-in account to grant itself owner access.
revoke all on function public.enable_owner_mode() from public, anon, authenticated;
drop function if exists public.enable_owner_mode();

-- Existing venue owners must now have explicit owner_enabled approval to manage data.
drop policy if exists "owners read own venues" on public.venues;
create policy "approved owners read own venues" on public.venues for select to authenticated
  using ((select auth.uid()) = owner_id and exists (select 1 from public.profiles p where p.id = owner_id and p.owner_enabled));
drop policy if exists "owners create own venues" on public.venues;
create policy "approved owners create own venues" on public.venues for insert to authenticated
  with check ((select auth.uid()) = owner_id and exists (select 1 from public.profiles p where p.id = owner_id and p.owner_enabled));
drop policy if exists "owners update own venues" on public.venues;
create policy "approved owners update own venues" on public.venues for update to authenticated
  using ((select auth.uid()) = owner_id and exists (select 1 from public.profiles p where p.id = owner_id and p.owner_enabled))
  with check ((select auth.uid()) = owner_id and exists (select 1 from public.profiles p where p.id = owner_id and p.owner_enabled));
drop policy if exists "owners delete own venues" on public.venues;
create policy "approved owners delete own venues" on public.venues for delete to authenticated
  using ((select auth.uid()) = owner_id and exists (select 1 from public.profiles p where p.id = owner_id and p.owner_enabled));

 drop policy if exists "owners manage own venue courts" on public.courts;
create policy "approved owners manage own venue courts" on public.courts for all to authenticated
  using (exists (select 1 from public.venues v join public.profiles p on p.id = v.owner_id where v.id = venue_id and v.owner_id = (select auth.uid()) and v.status <> 'suspended' and p.owner_enabled))
  with check (exists (select 1 from public.venues v join public.profiles p on p.id = v.owner_id where v.id = venue_id and v.owner_id = (select auth.uid()) and v.status <> 'suspended' and p.owner_enabled));

drop policy if exists "owners manage own weekly hours" on public.venue_weekly_hours;
create policy "approved owners manage own weekly hours" on public.venue_weekly_hours for all to authenticated
  using (exists (select 1 from public.venues v join public.profiles p on p.id = v.owner_id where v.id = venue_id and v.owner_id = (select auth.uid()) and p.owner_enabled))
  with check (exists (select 1 from public.venues v join public.profiles p on p.id = v.owner_id where v.id = venue_id and v.owner_id = (select auth.uid()) and p.owner_enabled));

drop policy if exists "owners manage own weekly overrides" on public.venue_weekly_overrides;
create policy "approved owners manage own weekly overrides" on public.venue_weekly_overrides for all to authenticated
  using (exists (select 1 from public.venues v join public.profiles p on p.id = v.owner_id where v.id = venue_id and v.owner_id = (select auth.uid()) and p.owner_enabled))
  with check (exists (select 1 from public.venues v join public.profiles p on p.id = v.owner_id where v.id = venue_id and v.owner_id = (select auth.uid()) and p.owner_enabled));

drop policy if exists "owners manage own court blocks" on public.court_blocks;
create policy "approved owners manage own court blocks" on public.court_blocks for all to authenticated
  using (exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id join public.profiles p on p.id = v.owner_id where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled))
  with check (exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id join public.profiles p on p.id = v.owner_id where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled));

drop policy if exists "venue owners read bookings" on public.bookings;
create policy "approved venue owners read bookings" on public.bookings for select to authenticated
  using (exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id join public.profiles p on p.id = v.owner_id where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled));

-- Manual review: set the application status and profiles.owner_enabled = true only after verification.

-- ===== 202611280009_public_booking_read_grant.sql =====
-- The homepage reads only non-sensitive booking availability fields directly.
-- RLS limits visible rows to active bookings at published venues.
grant select (court_id, starts_at, ends_at, status)
  on table public.bookings
  to anon, authenticated;

-- ===== 202611280010_create_booking.sql =====
-- Create a confirmed booking only after validating the published court's current schedule.
-- The exclusion constraint on bookings remains the final concurrency guard.
create or replace function public.create_booking(
  p_court_id uuid,
  p_service_date date,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  player uuid := auth.uid();
  court_row record;
  service_date date;
  service_week_start date;
  service_weekday smallint;
  open_time time;
  close_time time;
  is_closed boolean;
  local_start timestamp;
  local_end timestamp;
  opens_at timestamp;
  closes_at timestamp;
  booking_id uuid;
  rate integer;
  hours integer;
begin
  if player is null then
    raise exception 'Sign in before booking a court.';
  end if;
  if p_service_date is null or p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'Choose a valid start and end time.';
  end if;
  if extract(epoch from (p_ends_at - p_starts_at))::integer % 3600 <> 0
    or extract(minute from p_starts_at at time zone 'Asia/Manila') <> 0
    or extract(second from p_starts_at at time zone 'Asia/Manila') <> 0
    or extract(minute from p_ends_at at time zone 'Asia/Manila') <> 0
    or extract(second from p_ends_at at time zone 'Asia/Manila') <> 0 then
    raise exception 'Bookings must use whole-hour time ranges.';
  end if;
  if p_starts_at <= now() then
    raise exception 'Choose a future time.';
  end if;

  select c.id, c.venue_id, c.hourly_rate_php, v.schedule_repeats_weekly
    into court_row
    from public.courts c
    join public.venues v on v.id = c.venue_id
   where c.id = p_court_id
     and c.is_active
     and v.status = 'published';
  if not found then
    raise exception 'This court is not currently available for booking.';
  end if;

  local_start := p_starts_at at time zone 'Asia/Manila';
  local_end := p_ends_at at time zone 'Asia/Manila';
  -- The selected service date keeps overnight sessions tied to the day whose
  -- published hours they use, even when the session starts after midnight.
  service_date := p_service_date;
  service_week_start := service_date - extract(dow from service_date)::integer;
  service_weekday := extract(dow from service_date)::smallint;

  select o.opens_at, o.closes_at, o.is_closed
    into open_time, close_time, is_closed
    from public.venue_weekly_overrides o
   where o.venue_id = court_row.venue_id
     and o.week_start = service_week_start
     and o.weekday = service_weekday;

  if not found then
    if not court_row.schedule_repeats_weekly then
      raise exception 'The court has no published schedule for this week.';
    end if;
    select h.opens_at, h.closes_at, h.is_closed
      into open_time, close_time, is_closed
      from public.venue_weekly_hours h
     where h.venue_id = court_row.venue_id
       and h.weekday = service_weekday;
    if not found then
      raise exception 'The court has no published hours for this day.';
    end if;
  end if;

  if is_closed or open_time is null or close_time is null then
    raise exception 'The court is closed on this date.';
  end if;
  opens_at := service_date + open_time;
  closes_at := service_date + close_time;
  if close_time <= open_time then
    closes_at := closes_at + interval '1 day';
  end if;
  if local_start < opens_at or local_end > closes_at then
    raise exception 'The selected time is outside the court opening hours.';
  end if;

  if exists (
    select 1 from public.court_blocks b
     where b.court_id = p_court_id
       and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    raise exception 'The selected time is blocked by the court.';
  end if;

  hours := extract(epoch from (p_ends_at - p_starts_at))::integer / 3600;
  rate := court_row.hourly_rate_php;
  begin
    insert into public.bookings (
      court_id, player_id, starts_at, ends_at, hourly_rate_php,
      total_amount_php, reservation_fee_php, status, payment_status
    ) values (
      p_court_id, player, p_starts_at, p_ends_at, rate,
      rate * hours, 0, 'confirmed', 'not_required'
    ) returning id into booking_id;
  exception when exclusion_violation then
    raise exception 'That time was just booked. Please choose another available time.';
  end;

  return booking_id;
end;
$$;

revoke all on function public.create_booking(uuid, date, timestamptz, timestamptz) from public, anon;
grant execute on function public.create_booking(uuid, date, timestamptz, timestamptz) to authenticated;

-- ===== 202611280011_booking_management.sql =====
-- Private, role-scoped booking list. This avoids granting broad access to booking rows.
create or replace function public.get_my_bookings(p_owner_view boolean default false)
returns table (
  id uuid,
  court_name text,
  venue_id uuid,
  venue_name text,
  venue_address text,
  player_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  total_amount_php integer,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Sign in to view bookings.';
  end if;

  if p_owner_view then
    if not exists (
      select 1 from public.profiles p
       where p.id = current_user_id and p.owner_enabled
    ) then
      raise exception 'Verified owner access is required to manage venue bookings.';
    end if;

    return query
    select b.id, c.name, v.id, v.business_name,
           concat_ws(', ', v.street_address, v.barangay, v.city, v.province),
           coalesce(nullif(trim(player.full_name), ''), 'Player'),
           b.starts_at, b.ends_at, b.total_amount_php, b.status::text, b.created_at
      from public.bookings b
      join public.courts c on c.id = b.court_id
      join public.venues v on v.id = c.venue_id
      left join public.profiles player on player.id = b.player_id
     where v.owner_id = current_user_id
     order by b.starts_at desc;
  else
    return query
    select b.id, c.name, v.id, v.business_name,
           concat_ws(', ', v.street_address, v.barangay, v.city, v.province),
           coalesce(nullif(trim(player.full_name), ''), 'You'),
           b.starts_at, b.ends_at, b.total_amount_php, b.status::text, b.created_at
      from public.bookings b
      join public.courts c on c.id = b.court_id
      join public.venues v on v.id = c.venue_id
      left join public.profiles player on player.id = b.player_id
     where b.player_id = current_user_id
     order by b.starts_at desc;
  end if;
end;
$$;

-- Either party may cancel a future active reservation. Cancelled slots become available again.
create or replace function public.cancel_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Sign in to cancel a booking.';
  end if;

  update public.bookings b
     set status = 'cancelled', updated_at = now()
   where b.id = p_booking_id
     and b.starts_at > now()
     and b.status in ('awaiting_payment', 'payment_reported', 'confirmed')
     and (
       b.player_id = current_user_id
       or exists (
         select 1
           from public.courts c
           join public.venues v on v.id = c.venue_id
           join public.profiles owner_profile on owner_profile.id = v.owner_id
          where c.id = b.court_id
            and v.owner_id = current_user_id
            and owner_profile.owner_enabled
       )
     );

  if not found then
    raise exception 'This booking cannot be cancelled. It may have started, already been cancelled, or belong to another account.';
  end if;
end;
$$;

revoke all on function public.get_my_bookings(boolean) from public, anon;
grant execute on function public.get_my_bookings(boolean) to authenticated;
revoke all on function public.cancel_booking(uuid) from public, anon;
grant execute on function public.cancel_booking(uuid) to authenticated;

notify pgrst, 'reload schema';

-- ===== 202611280012_booking_email_read_grant.sql =====
-- The server-side email route uses the Supabase service_role key to load the
-- booking's recipients and reservation details. Grant only the columns it needs.
grant select (id, player_id, court_id, starts_at, ends_at, total_amount_php, status)
  on table public.bookings to service_role;

grant select (id, name, venue_id)
  on table public.courts to service_role;

grant select (id, owner_id, business_name, street_address, barangay, city, province)
  on table public.venues to service_role;

grant select (id, full_name)
  on table public.profiles to service_role;

-- ===== 202611280013_in_app_notifications.sql =====
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  type text not null check (type in ('booking_confirmed', 'booking_cancelled')),
  title text not null,
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, booking_id, type)
);

create index notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where read_at is null;

alter table public.notifications enable row level security;

create policy "users read their own notifications" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "users update their own notifications" on public.notifications
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.notifications from anon, authenticated;
grant select (id, booking_id, type, title, message, read_at, created_at)
  on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create or replace function public.write_booking_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  venue_owner_id uuid;
  venue_name text;
  court_name text;
  player_name text;
  session_label text;
begin
  if tg_op = 'INSERT' and new.status = 'confirmed' then
    select v.owner_id, v.business_name, c.name
      into venue_owner_id, venue_name, court_name
      from public.courts c
      join public.venues v on v.id = c.venue_id
     where c.id = new.court_id;

    select coalesce(nullif(trim(p.full_name), ''), 'A player')
      into player_name
      from public.profiles p
     where p.id = new.player_id;

    session_label := to_char(new.starts_at at time zone 'Asia/Manila', 'Dy, Mon DD, YYYY')
      || ' Â· ' || to_char(new.starts_at at time zone 'Asia/Manila', 'FMHH12:MI AM')
      || 'â€“' || to_char(new.ends_at at time zone 'Asia/Manila', 'FMHH12:MI AM');

    if new.player_id is not null then
      insert into public.notifications (user_id, booking_id, type, title, message)
      values (new.player_id, new.id, 'booking_confirmed', 'Reservation confirmed',
        'Your booking at ' || venue_name || ' Â· ' || court_name || ' is confirmed for ' || session_label || '.')
      on conflict (user_id, booking_id, type) do nothing;
    end if;

    if venue_owner_id is not null then
      insert into public.notifications (user_id, booking_id, type, title, message)
      values (venue_owner_id, new.id, 'booking_confirmed', 'New court booking',
        player_name || ' booked ' || court_name || ' at ' || venue_name || ' for ' || session_label || '.')
      on conflict (user_id, booking_id, type) do nothing;
    end if;
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'cancelled' then
    select v.owner_id, v.business_name, c.name
      into venue_owner_id, venue_name, court_name
      from public.courts c
      join public.venues v on v.id = c.venue_id
     where c.id = new.court_id;

    select coalesce(nullif(trim(p.full_name), ''), 'A player')
      into player_name
      from public.profiles p
     where p.id = new.player_id;

    session_label := to_char(new.starts_at at time zone 'Asia/Manila', 'Dy, Mon DD, YYYY')
      || ' Â· ' || to_char(new.starts_at at time zone 'Asia/Manila', 'FMHH12:MI AM')
      || 'â€“' || to_char(new.ends_at at time zone 'Asia/Manila', 'FMHH12:MI AM');

    if new.player_id is not null then
      insert into public.notifications (user_id, booking_id, type, title, message)
      values (new.player_id, new.id, 'booking_cancelled', 'Booking cancelled',
        'Your booking at ' || venue_name || ' Â· ' || court_name || ' for ' || session_label || ' was cancelled.')
      on conflict (user_id, booking_id, type) do nothing;
    end if;

    if venue_owner_id is not null then
      insert into public.notifications (user_id, booking_id, type, title, message)
      values (venue_owner_id, new.id, 'booking_cancelled', 'Booking cancelled',
        player_name || '''s booking for ' || court_name || ' at ' || venue_name || ' (' || session_label || ') was cancelled.')
      on conflict (user_id, booking_id, type) do nothing;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.write_booking_notifications() from public, anon, authenticated;

create trigger booking_notifications_after_insert
  after insert on public.bookings
  for each row execute function public.write_booking_notifications();

create trigger booking_notifications_after_cancel
  after update of status on public.bookings
  for each row execute function public.write_booking_notifications();

-- Notify both parties about existing upcoming reservations when this migration is installed.
with upcoming_bookings as (
  select b.id, b.player_id, v.owner_id, c.name as court_name, v.business_name as venue_name,
         to_char(b.starts_at at time zone 'Asia/Manila', 'Dy, Mon DD, YYYY')
           || ' Â· ' || to_char(b.starts_at at time zone 'Asia/Manila', 'FMHH12:MI AM')
           || 'â€“' || to_char(b.ends_at at time zone 'Asia/Manila', 'FMHH12:MI AM') as session_label,
         coalesce(nullif(trim(player.full_name), ''), 'A player') as player_name
    from public.bookings b
    join public.courts c on c.id = b.court_id
    join public.venues v on v.id = c.venue_id
    left join public.profiles player on player.id = b.player_id
   where b.status = 'confirmed'
     and b.starts_at > now()
), notifications_to_create as (
  select player_id as user_id, id as booking_id, 'booking_confirmed'::text as type,
         'Reservation confirmed'::text as title,
         'Your booking at ' || venue_name || ' Â· ' || court_name || ' is confirmed for ' || session_label || '.' as message
    from upcoming_bookings where player_id is not null
  union all
  select owner_id, id, 'booking_confirmed'::text, 'New court booking'::text,
         player_name || ' booked ' || court_name || ' at ' || venue_name || ' for ' || session_label || '.'
    from upcoming_bookings where owner_id is not null
)
insert into public.notifications (user_id, booking_id, type, title, message)
select user_id, booking_id, type, title, message from notifications_to_create
on conflict (user_id, booking_id, type) do nothing;

notify pgrst, 'reload schema';

-- ===== 202611290001_single_published_venue.sql =====
-- The existing rows are test data; the user approved a full reset.
-- Truncating auth.users cascades to profiles and all app-owned records,
-- including venues, courts, schedules, bookings, notifications, and applications.
begin;

truncate table auth.users cascade;

-- Only one profile may be granted owner access in this deployment.
create unique index if not exists profiles_single_owner_idx
  on public.profiles ((true))
  where owner_enabled = true or role = 'owner';

comment on index public.profiles_single_owner_idx is
  'Rally single-owner deployment: only one profile may be owner-enabled or use owner role.';

-- This installation is for one venue. Only one venue can be published and bookable at a time.
create unique index if not exists venues_single_published_idx
  on public.venues ((true))
  where status = 'published';

comment on index public.venues_single_published_idx is
  'Rally single-venue deployment: only one venue may be published at once.';

-- Owner access for this installation is granted directly after verification;
-- disable the retired self-service application RPC.
revoke all on function public.submit_owner_application(text, text, text, text, text, text)
  from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- ===== 202611290002_single_owner.sql =====
-- Allow at most one owner profile. Player accounts remain unrestricted.
create unique index if not exists profiles_single_owner_idx
  on public.profiles ((true))
  where owner_enabled = true or role = 'owner';

comment on index public.profiles_single_owner_idx is
  'Rally single-owner deployment: only one profile may be owner-enabled or use owner role.';

-- ===== 202611290003_per_court_schedules.sql =====
-- Move opening hours from venue-wide records to each court. Existing venue
-- schedules are copied to every court so the migration preserves availability.
begin;

alter table public.courts
  add column if not exists schedule_repeats_weekly boolean not null default false;

create table if not exists public.court_weekly_hours (
  id uuid primary key default gen_random_uuid(),
  court_id uuid not null references public.courts(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time,
  closes_at time,
  is_closed boolean not null default false,
  unique (court_id, weekday),
  check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  )
);

create table if not exists public.court_weekly_overrides (
  id uuid primary key default gen_random_uuid(),
  court_id uuid not null references public.courts(id) on delete cascade,
  week_start date not null,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time,
  closes_at time,
  is_closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (court_id, week_start, weekday),
  check (extract(dow from week_start) = 0),
  check (
    (is_closed and opens_at is null and closes_at is null)
    or (not is_closed and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  )
);

create index if not exists court_weekly_overrides_range_idx
  on public.court_weekly_overrides(court_id, week_start);

-- Preserve the old shared schedule by copying it to each existing court.
insert into public.court_weekly_hours (court_id, weekday, opens_at, closes_at, is_closed)
select c.id, h.weekday, h.opens_at, h.closes_at, h.is_closed
from public.courts c
join public.venue_weekly_hours h on h.venue_id = c.venue_id
on conflict (court_id, weekday) do nothing;

insert into public.court_weekly_overrides (court_id, week_start, weekday, opens_at, closes_at, is_closed)
select c.id, h.week_start, h.weekday, h.opens_at, h.closes_at, h.is_closed
from public.courts c
join public.venue_weekly_overrides h on h.venue_id = c.venue_id
on conflict (court_id, week_start, weekday) do nothing;

update public.courts c
set schedule_repeats_weekly = v.schedule_repeats_weekly
from public.venues v
where v.id = c.venue_id;

-- This deployment has one verified owner and one venue, with courts beneath it.
create unique index if not exists venues_single_owner_idx on public.venues(owner_id);

alter table public.court_weekly_hours enable row level security;
alter table public.court_weekly_overrides enable row level security;

create policy "court hours at published venues are public" on public.court_weekly_hours
  for select to anon, authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and c.is_active and v.status = 'published')
  );
create policy "approved owners manage own court hours" on public.court_weekly_hours
  for all to authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      join public.profiles p on p.id = v.owner_id
      where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled)
  ) with check (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      join public.profiles p on p.id = v.owner_id
      where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled)
  );

create policy "court overrides at published venues are public" on public.court_weekly_overrides
  for select to anon, authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      where c.id = court_id and c.is_active and v.status = 'published')
  );
create policy "approved owners manage own court overrides" on public.court_weekly_overrides
  for all to authenticated using (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      join public.profiles p on p.id = v.owner_id
      where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled)
  ) with check (
    exists (select 1 from public.courts c join public.venues v on v.id = c.venue_id
      join public.profiles p on p.id = v.owner_id
      where c.id = court_id and v.owner_id = (select auth.uid()) and p.owner_enabled)
  );

grant select on public.court_weekly_hours, public.court_weekly_overrides to anon, authenticated;
grant insert, update, delete on public.court_weekly_hours, public.court_weekly_overrides to authenticated;

-- Booking validation reads the selected court's schedule, including its own
-- weekly overrides and recurrence setting.
create or replace function public.create_booking(
  p_court_id uuid,
  p_service_date date,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  player uuid := auth.uid();
  court_row record;
  service_date date;
  service_week_start date;
  service_weekday smallint;
  open_time time;
  close_time time;
  is_closed boolean;
  local_start timestamp;
  local_end timestamp;
  opens_at timestamp;
  closes_at timestamp;
  booking_id uuid;
  rate integer;
  hours integer;
begin
  if player is null then raise exception 'Sign in before booking a court.'; end if;
  if p_service_date is null or p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'Choose a valid start and end time.';
  end if;
  if extract(epoch from (p_ends_at - p_starts_at))::integer % 3600 <> 0
    or extract(minute from p_starts_at at time zone 'Asia/Manila') <> 0
    or extract(second from p_starts_at at time zone 'Asia/Manila') <> 0
    or extract(minute from p_ends_at at time zone 'Asia/Manila') <> 0
    or extract(second from p_ends_at at time zone 'Asia/Manila') <> 0 then
    raise exception 'Bookings must use whole-hour time ranges.';
  end if;
  if p_starts_at <= now() then raise exception 'Choose a future time.'; end if;

  select c.id, c.venue_id, c.hourly_rate_php, c.schedule_repeats_weekly
    into court_row
    from public.courts c join public.venues v on v.id = c.venue_id
   where c.id = p_court_id and c.is_active and v.status = 'published';
  if not found then raise exception 'This court is not currently available for booking.'; end if;

  local_start := p_starts_at at time zone 'Asia/Manila';
  local_end := p_ends_at at time zone 'Asia/Manila';
  service_date := p_service_date;
  service_week_start := service_date - extract(dow from service_date)::integer;
  service_weekday := extract(dow from service_date)::smallint;

  select o.opens_at, o.closes_at, o.is_closed into open_time, close_time, is_closed
    from public.court_weekly_overrides o
   where o.court_id = p_court_id and o.week_start = service_week_start and o.weekday = service_weekday;
  if not found then
    if not court_row.schedule_repeats_weekly then
      raise exception 'The court has no published schedule for this week.';
    end if;
    select h.opens_at, h.closes_at, h.is_closed into open_time, close_time, is_closed
      from public.court_weekly_hours h where h.court_id = p_court_id and h.weekday = service_weekday;
    if not found then raise exception 'The court has no published hours for this day.'; end if;
  end if;

  if is_closed or open_time is null or close_time is null then raise exception 'The court is closed on this date.'; end if;
  opens_at := service_date + open_time;
  closes_at := service_date + close_time;
  if close_time <= open_time then closes_at := closes_at + interval '1 day'; end if;
  if local_start < opens_at or local_end > closes_at then
    raise exception 'The selected time is outside the court opening hours.';
  end if;
  if exists (select 1 from public.court_blocks b where b.court_id = p_court_id
    and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')) then
    raise exception 'The selected time is blocked by the court.';
  end if;

  hours := extract(epoch from (p_ends_at - p_starts_at))::integer / 3600;
  rate := court_row.hourly_rate_php;
  begin
    insert into public.bookings (
      court_id, player_id, starts_at, ends_at, hourly_rate_php,
      total_amount_php, reservation_fee_php, status, payment_status
    ) values (p_court_id, player, p_starts_at, p_ends_at, rate, rate * hours, 0, 'confirmed', 'not_required')
    returning id into booking_id;
  exception when exclusion_violation then
    raise exception 'That time was just booked. Please choose another available time.';
  end;
  return booking_id;
end;
$$;

revoke all on function public.create_booking(uuid, date, timestamptz, timestamptz) from public, anon;
grant execute on function public.create_booking(uuid, date, timestamptz, timestamptz) to authenticated;

-- The per-court copies are now authoritative; remove the obsolete venue-wide
-- schedule storage and repeat flag so there is only one source of truth.
drop table public.venue_weekly_overrides;
drop table public.venue_weekly_hours;
alter table public.venues drop column if exists schedule_repeats_weekly;

notify pgrst, 'reload schema';
commit;

-- ===== 202611300001_published_owner_contact.sql =====
-- Authenticated viewers can read only the public contact fields for a published venue.
create or replace function public.get_published_venue_owner_contact(p_venue_id uuid)
returns table(owner_name text, owner_phone text)
language sql
stable
security definer
set search_path = public
as $$
  select nullif(btrim(p.full_name), ''), nullif(btrim(p.phone), '')
  from public.venues v
  join public.profiles p on p.id = v.owner_id
  where v.id = p_venue_id
    and v.status = 'published'
    and auth.uid() is not null
  limit 1;
$$;

revoke all on function public.get_published_venue_owner_contact(uuid) from public, anon;
grant execute on function public.get_published_venue_owner_contact(uuid) to authenticated;

comment on function public.get_published_venue_owner_contact(uuid) is
  'Returns only the owner name and phone for an authenticated viewer of a published venue.';

-- ===== 202612110001_block_direct_booking_inserts.sql =====
-- Reservations are created only through create_booking, which rejects past start
-- times and checks the court schedule and price. Direct inserts skipped all of that.
-- Existing rows are not touched.
revoke insert on public.bookings from authenticated;
drop policy if exists "verified players create booking requests" on public.bookings;

notify pgrst, 'reload schema';

-- ===== 202612110002_cancellation_cutoff.sql =====
-- Players may cancel only while more than 8 hours remain before the start. The
-- approved venue owner may cancel any active reservation until it starts.
-- lib/cancellation.ts holds the same number of hours: change them together.
create or replace function public.cancel_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  is_venue_owner boolean;
  booking_start timestamptz;
begin
  if current_user_id is null then
    raise exception 'Sign in to cancel a booking.';
  end if;

  is_venue_owner := exists (
    select 1
      from public.bookings b
      join public.courts c on c.id = b.court_id
      join public.venues v on v.id = c.venue_id
      join public.profiles owner_profile on owner_profile.id = v.owner_id
     where b.id = p_booking_id
       and v.owner_id = current_user_id
       and owner_profile.owner_enabled
  );

  select b.starts_at into booking_start
    from public.bookings b
   where b.id = p_booking_id
     and b.starts_at > now()
     and b.status in ('awaiting_payment', 'payment_reported', 'confirmed')
     and (is_venue_owner or b.player_id = current_user_id)
     for update;

  if not found then
    raise exception 'This booking cannot be cancelled. It may have started, already been cancelled, or belong to another account.';
  end if;

  if not is_venue_owner and booking_start <= now() + interval '8 hours' then
    raise exception 'Online cancellation closes 8 hours before your game, so the venue has time to offer the slot to someone else. For emergencies, please contact the venue.';
  end if;

  update public.bookings
     set status = 'cancelled', updated_at = now()
   where id = p_booking_id;
end;
$$;

revoke all on function public.cancel_booking(uuid) from public, anon;
grant execute on function public.cancel_booking(uuid) to authenticated;

notify pgrst, 'reload schema';
