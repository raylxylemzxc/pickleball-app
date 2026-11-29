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
