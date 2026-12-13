alter table public.orders
  add column confirmation_email_sent_at timestamptz,
  add column admin_email_sent_at timestamptz;

create table public.admin_settings (
  id boolean primary key default true check (id),
  new_order_emails_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

grant select, update on public.admin_settings to authenticated;
grant all on public.admin_settings to service_role;

alter table public.admin_settings enable row level security;

create policy "Admins read admin settings" on public.admin_settings
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update admin settings" on public.admin_settings
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));

insert into public.admin_settings (id) values (true);