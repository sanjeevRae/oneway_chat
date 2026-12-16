begin;

create table if not exists public.widget_branding (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  logo_webp text check (length(logo_webp) <= 131072 and logo_webp ~ '^[A-Za-z0-9+/]+={0,2}$'),
  whatsapp_number text check (whatsapp_number ~ '^[1-9][0-9]{6,14}$')
);

alter table public.widget_branding enable row level security;
revoke all on public.widget_branding from public, anon, authenticated;
grant select, insert, update on public.widget_branding to service_role;

create or replace function public.find_chat_contact_sections(org_id uuid)
returns table(content text, source_url text)
language sql stable
set search_path = ''
as $$
  with candidates as (
    select ds.id, ds.content, d.url,
           ds.content ~* '(whats[[:blank:]]*app|wa\.me/)' as has_whatsapp
    from public.document_sections ds
    join public.documents d on d.id = ds.document_id and d.organization_id = ds.organization_id
    where ds.organization_id = org_id
      and d.status = 'ready'
      and ds.content ~* '(whats[[:blank:]]*app|wa\.me/|e-?mail|mailto:|contact us|reach us|phone|telephone|tel:|call us|/contact|/support|/help|#contact)'
  )
  (select c.content, c.url from candidates c where c.has_whatsapp order by c.id desc limit 100)
  union all
  (select c.content, c.url from candidates c where not c.has_whatsapp order by c.id desc limit 100);
$$;

revoke all on function public.find_chat_contact_sections(uuid) from public, anon, authenticated;
grant execute on function public.find_chat_contact_sections(uuid) to service_role;

-- Membership and roles are assigned by the signup trigger or the service role.
-- Prevent clients from changing tenant membership and source data via profiles.
revoke insert, update on public.profiles from public, anon, authenticated;
grant update (full_name) on public.profiles to authenticated;

commit;
