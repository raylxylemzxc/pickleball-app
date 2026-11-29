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
