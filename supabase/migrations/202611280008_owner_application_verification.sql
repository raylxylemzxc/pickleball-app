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
