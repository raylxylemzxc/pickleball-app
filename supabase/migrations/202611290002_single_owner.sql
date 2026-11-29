-- Allow at most one owner profile. Player accounts remain unrestricted.
create unique index if not exists profiles_single_owner_idx
  on public.profiles ((true))
  where owner_enabled = true or role = 'owner';

comment on index public.profiles_single_owner_idx is
  'Rally single-owner deployment: only one profile may be owner-enabled or use owner role.';
