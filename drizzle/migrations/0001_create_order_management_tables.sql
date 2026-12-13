-- Roles
create type public.app_role as enum ('admin');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

create policy "Users can read their own roles" on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Shared updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- Enums
create type public.payment_status as enum ('pending', 'paid', 'failed', 'refunded');
create type public.workflow_status as enum (
  'awaiting_file_upload',
  'files_received',
  'awaiting_editing',
  'editing_in_progress',
  'quality_control',
  'ready_for_delivery',
  'delivered',
  'completed'
);

-- Photographers
create table public.photographers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique,
  name text not null,
  business_name text not null,
  email text not null,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index photographers_email_lower_idx on public.photographers (lower(email));
grant select, insert, update, delete on public.photographers to authenticated;
grant all on public.photographers to service_role;
alter table public.photographers enable row level security;

create policy "Photographers read own record, admins read all" on public.photographers
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
create policy "Admins create photographers" on public.photographers
  for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update photographers" on public.photographers
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins delete photographers" on public.photographers
  for delete to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));

create trigger photographers_set_updated_at
  before update on public.photographers
  for each row execute function public.set_updated_at();

-- Orders
create sequence public.order_reference_seq;
grant usage on sequence public.order_reference_seq to authenticated, service_role;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_reference text not null unique
    default ('ORV-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.order_reference_seq')::text, 4, '0')),
  photographer_id uuid not null references public.photographers(id) on delete restrict,
  package_name text not null,
  photograph_count integer not null check (photograph_count > 0),
  amount_pence integer not null check (amount_pence >= 0),
  currency text not null default 'gbp',
  stripe_payment_reference text unique,
  payment_status public.payment_status not null default 'pending',
  workflow_status public.workflow_status not null default 'awaiting_file_upload',
  masv_upload_link text,
  delivery_link text,
  upload_received_at timestamptz,
  delivered_at timestamptz,
  editing_instructions text not null default '',
  style_preferences text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter sequence public.order_reference_seq owned by public.orders.order_reference;
create index orders_photographer_created_idx on public.orders (photographer_id, created_at desc);
create index orders_workflow_status_idx on public.orders (workflow_status);
grant select, insert, update, delete on public.orders to authenticated;
grant all on public.orders to service_role;
alter table public.orders enable row level security;

create policy "Photographers read own orders, admins read all" on public.orders
  for select to authenticated
  using (
    photographer_id in (select id from public.photographers where user_id = (select auth.uid()))
    or (select public.has_role((select auth.uid()), 'admin'))
  );
create policy "Admins create orders" on public.orders
  for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update orders" on public.orders
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins delete orders" on public.orders
  for delete to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));

create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- Internal notes (admin only)
create table public.order_internal_notes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  author_id uuid,
  note text not null,
  created_at timestamptz not null default now()
);
create index order_internal_notes_order_created_idx on public.order_internal_notes (order_id, created_at desc);
grant select, insert, update, delete on public.order_internal_notes to authenticated;
grant all on public.order_internal_notes to service_role;
alter table public.order_internal_notes enable row level security;

create policy "Admins read internal notes" on public.order_internal_notes
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins create internal notes" on public.order_internal_notes
  for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update internal notes" on public.order_internal_notes
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins delete internal notes" on public.order_internal_notes
  for delete to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));