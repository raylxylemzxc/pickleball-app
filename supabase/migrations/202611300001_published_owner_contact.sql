-- Authenticated players can see the contact details needed to identify and reach
-- the owner of a published venue. Profiles remain private for all other fields.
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
