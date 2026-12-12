-- ============================================================================
-- Scanly v2 — multi-store, role-based, audited inventory
-- Fresh install. Safe to run more than once (idempotent).
--
-- Run it in the Supabase SQL editor:
--   https://supabase.com/dashboard/project/<your-project>/sql
--
-- Upgrading an existing v1 project (single `inventory` table)? Use
-- supabase/migrate_v1_to_v2.sql instead; it contains this file plus the
-- steps that lock and keep your old data.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Types
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'user_role' and typnamespace = 'public'::regnamespace) then
    create type public.user_role as enum ('admin', 'staff');
  end if;
  if not exists (select 1 from pg_type where typname = 'movement_type' and typnamespace = 'public'::regnamespace) then
    create type public.movement_type as enum ('stock_in', 'stock_out', 'adjustment');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- Tables
-- ----------------------------------------------------------------------------
create table if not exists public.stores (
  store_id       uuid primary key default gen_random_uuid(),
  store_name     text not null check (char_length(btrim(store_name)) between 1 and 100),
  -- Staff type this code to join. Alphabet has no 0/O/1/I so it is easy to read out loud.
  store_code     text not null unique check (store_code ~ '^SCN-[A-HJ-NP-Z2-9]{4}$'),
  address        text check (address is null or char_length(address) <= 255),
  contact_number text check (contact_number is null or char_length(contact_number) <= 20),
  created_at     timestamptz not null default now()
);

create table if not exists public.users (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  store_id   uuid not null references public.stores (store_id) on delete cascade,
  full_name  text not null check (char_length(btrim(full_name)) between 1 and 100),
  email      text not null,                       -- copied from auth.users, display only
  role       public.user_role not null default 'staff',
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  category_id   uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores (store_id) on delete cascade,
  category_name text not null check (char_length(btrim(category_name)) between 1 and 80),
  unique (store_id, category_name)
);

create table if not exists public.products (
  product_id       uuid primary key default gen_random_uuid(),
  store_id         uuid not null references public.stores (store_id) on delete cascade,
  category_id      uuid references public.categories (category_id) on delete set null,
  barcode          text not null check (char_length(btrim(barcode)) between 1 and 64),
  sku              text check (sku is null or (char_length(sku) between 1 and 40 and sku ~ '^[A-Z0-9][A-Z0-9._/-]*$')),
  product_name     text not null check (char_length(btrim(product_name)) between 1 and 100),
  unit_price       numeric(10,2) not null check (unit_price between 0 and 10000000),
  cost_price       numeric(10,2) check (cost_price is null or cost_price between 0 and 10000000),
  quantity_on_hand integer not null default 0 check (quantity_on_hand between 0 and 1000000),
  reorder_level    integer not null default 10 check (reorder_level between 0 and 1000000),
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (store_id, barcode)
);
create unique index if not exists products_store_sku_key
  on public.products (store_id, sku) where sku is not null;

create table if not exists public.stock_movements (
  movement_id       bigint generated always as identity primary key,
  store_id          uuid not null references public.stores (store_id) on delete cascade,
  product_id        uuid not null references public.products (product_id) on delete restrict,
  user_id           uuid references public.users (user_id) on delete set null,
  movement_type     public.movement_type not null,
  quantity_change   integer not null check (quantity_change <> 0),
  quantity_after    integer not null check (quantity_after between 0 and 1000000),
  remarks           text check (remarks is null or char_length(remarks) <= 255),
  client_request_id uuid,
  created_at        timestamptz not null default now(),
  constraint stock_movements_type_sign check (
    (movement_type = 'stock_in'   and quantity_change > 0) or
    (movement_type = 'stock_out'  and quantity_change < 0) or
    (movement_type = 'adjustment' and quantity_change <> 0
       and remarks is not null and char_length(btrim(remarks)) > 0)
  )
);
create unique index if not exists stock_movements_request_key
  on public.stock_movements (store_id, client_request_id) where client_request_id is not null;

create index if not exists products_store_name_idx      on public.products (store_id, product_name);
create index if not exists products_store_category_idx  on public.products (store_id, category_id);
create index if not exists movements_store_created_idx  on public.stock_movements (store_id, created_at desc);
create index if not exists movements_product_created_idx on public.stock_movements (product_id, created_at desc);
create index if not exists users_store_idx              on public.users (store_id);

-- ----------------------------------------------------------------------------
-- Helper functions used by RLS (security definer = they can read `users` even
-- though the caller's own access goes through RLS)
-- ----------------------------------------------------------------------------
create or replace function public.current_store_id()
returns uuid language sql stable security definer set search_path = public as $$
  select store_id from public.users where user_id = auth.uid() and is_active
$$;

create or replace function public.current_user_role()
returns public.user_role language sql stable security definer set search_path = public as $$
  select role from public.users where user_id = auth.uid() and is_active
$$;

create or replace function public.is_active_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where user_id = auth.uid() and is_active)
$$;

-- ----------------------------------------------------------------------------
-- Triggers
-- ----------------------------------------------------------------------------
-- products: normalise SKU, keep updated_at fresh, keep the category inside the same store.
create or replace function public.products_before_write()
returns trigger language plpgsql set search_path = public as $$
begin
  new.sku := nullif(upper(btrim(coalesce(new.sku, ''))), '');
  new.barcode := btrim(new.barcode);
  new.product_name := btrim(new.product_name);
  new.updated_at := now();
  if new.category_id is not null
     and not exists (select 1 from public.categories c
                     where c.category_id = new.category_id and c.store_id = new.store_id) then
    raise exception 'That category does not belong to this store.' using errcode = 'SC422';
  end if;
  return new;
end $$;

drop trigger if exists products_before_write on public.products;
create trigger products_before_write
  before insert or update on public.products
  for each row execute function public.products_before_write();

-- stock_movements is an immutable audit log. The only changes allowed are the ones
-- that happen as a side effect of a foreign key (depth > 1):
--   * ON DELETE CASCADE when a whole store is deleted
--   * ON DELETE SET NULL on user_id when a user is deleted
create or replace function public.stock_movements_immutable()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then
      return old;
    end if;
    raise exception 'Stock movements cannot be deleted. Record an adjustment instead.' using errcode = 'SC403';
  end if;

  if pg_trigger_depth() > 1
     and new.user_id is null
     and (new.movement_id, new.store_id, new.product_id, new.movement_type, new.quantity_change,
          new.quantity_after, new.remarks, new.client_request_id, new.created_at)
         is not distinct from
         (old.movement_id, old.store_id, old.product_id, old.movement_type, old.quantity_change,
          old.quantity_after, old.remarks, old.client_request_id, old.created_at) then
    return new;
  end if;
  raise exception 'Stock movements cannot be edited. Record an adjustment instead.' using errcode = 'SC403';
end $$;

drop trigger if exists stock_movements_immutable on public.stock_movements;
create trigger stock_movements_immutable
  before update or delete on public.stock_movements
  for each row execute function public.stock_movements_immutable();

-- ----------------------------------------------------------------------------
-- Store codes
-- ----------------------------------------------------------------------------
create or replace function public.generate_store_code()
returns text language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- 32 chars, no 0 O 1 I
  bytes bytea;
  code text;
  i int;
begin
  loop
    bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    code := 'SCN-';
    for i in 0..3 loop
      code := code || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.stores where store_code = code);
  end loop;
  return code;
end $$;

-- ----------------------------------------------------------------------------
-- Sign-up trigger: the ONLY way a profile (and a store) is created.
-- The role comes from `mode`, never from the client:
--   create_store -> new store + admin
--   join         -> existing store (by code) + staff
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  meta     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_mode   text  := meta ->> 'mode';
  v_name   text  := btrim(coalesce(meta ->> 'full_name', ''));
  v_store  uuid;
  v_role   public.user_role;
  v_code   text;
begin
  if char_length(v_name) not between 1 and 100 then
    raise exception 'Full name is required (1-100 characters).';
  end if;

  if v_mode = 'create_store' then
    if char_length(btrim(coalesce(meta ->> 'store_name', ''))) not between 1 and 100 then
      raise exception 'Store name is required (1-100 characters).';
    end if;
    insert into public.stores (store_name, store_code, address, contact_number)
    values (
      btrim(meta ->> 'store_name'),
      public.generate_store_code(),
      nullif(btrim(coalesce(meta ->> 'address', '')), ''),
      nullif(btrim(coalesce(meta ->> 'contact_number', '')), '')
    )
    returning store_id into v_store;
    v_role := 'admin';

  elsif v_mode = 'join' then
    v_code := upper(btrim(coalesce(meta ->> 'store_code', '')));
    select store_id into v_store from public.stores where store_code = v_code;
    if v_store is null then
      raise exception 'Unknown store code.';
    end if;
    v_role := 'staff';

  else
    raise exception 'Invalid sign-up request.';
  end if;

  insert into public.users (user_id, store_id, full_name, email, role, is_active)
  values (new.id, v_store, v_name, coalesce(new.email, ''), v_role, true);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- Row level security
-- ----------------------------------------------------------------------------
alter table public.stores          enable row level security;
alter table public.users           enable row level security;
alter table public.categories      enable row level security;
alter table public.products        enable row level security;
alter table public.stock_movements enable row level security;

-- Nobody but members of a store gets any access; anon gets nothing at all.
revoke all on public.stores, public.users, public.categories, public.products, public.stock_movements
  from anon, authenticated;

-- stores ---------------------------------------------------------------------
-- store_code is NOT selectable directly: staff must not be able to hand it out.
-- Admins read it through get_store_code().
grant select (store_id, store_name, address, contact_number, created_at) on public.stores to authenticated;
grant update (store_name, address, contact_number) on public.stores to authenticated;

drop policy if exists stores_select on public.stores;
create policy stores_select on public.stores for select to authenticated
  using (store_id = public.current_store_id());

drop policy if exists stores_update on public.stores;
create policy stores_update on public.stores for update to authenticated
  using (store_id = public.current_store_id() and public.current_user_role() = 'admin')
  with check (store_id = public.current_store_id() and public.current_user_role() = 'admin');

-- users ----------------------------------------------------------------------
grant select on public.users to authenticated;
grant update (full_name) on public.users to authenticated;

drop policy if exists users_select on public.users;
create policy users_select on public.users for select to authenticated
  using (store_id = public.current_store_id());

drop policy if exists users_update_self on public.users;
create policy users_update_self on public.users for update to authenticated
  using (user_id = auth.uid() and public.is_active_member())
  with check (user_id = auth.uid());

-- categories -----------------------------------------------------------------
grant select, delete on public.categories to authenticated;
grant insert (store_id, category_name) on public.categories to authenticated;
grant update (category_name) on public.categories to authenticated;

drop policy if exists categories_select on public.categories;
create policy categories_select on public.categories for select to authenticated
  using (store_id = public.current_store_id());

drop policy if exists categories_insert on public.categories;
create policy categories_insert on public.categories for insert to authenticated
  with check (store_id = public.current_store_id() and public.current_user_role() = 'admin');

drop policy if exists categories_update on public.categories;
create policy categories_update on public.categories for update to authenticated
  using (store_id = public.current_store_id() and public.current_user_role() = 'admin')
  with check (store_id = public.current_store_id() and public.current_user_role() = 'admin');

drop policy if exists categories_delete on public.categories;
create policy categories_delete on public.categories for delete to authenticated
  using (store_id = public.current_store_id() and public.current_user_role() = 'admin');

-- products -------------------------------------------------------------------
-- cost_price and quantity_on_hand are deliberately special:
--   * cost_price is not selectable (admins use get_product_costs())
--   * quantity_on_hand is not insertable/updatable (only record_stock_movement() changes it)
grant select (product_id, store_id, category_id, barcode, sku, product_name, unit_price,
              quantity_on_hand, reorder_level, is_active, created_at, updated_at)
  on public.products to authenticated;
grant insert (store_id, category_id, barcode, sku, product_name, unit_price, cost_price,
              reorder_level, is_active)
  on public.products to authenticated;
grant update (category_id, barcode, sku, product_name, unit_price, cost_price,
              reorder_level, is_active)
  on public.products to authenticated;

drop policy if exists products_select on public.products;
create policy products_select on public.products for select to authenticated
  using (store_id = public.current_store_id()
         and (is_active or public.current_user_role() = 'admin'));

drop policy if exists products_insert on public.products;
create policy products_insert on public.products for insert to authenticated
  with check (store_id = public.current_store_id() and public.current_user_role() = 'admin');

drop policy if exists products_update on public.products;
create policy products_update on public.products for update to authenticated
  using (store_id = public.current_store_id() and public.current_user_role() = 'admin')
  with check (store_id = public.current_store_id() and public.current_user_role() = 'admin');

-- stock_movements ------------------------------------------------------------
grant select on public.stock_movements to authenticated;

drop policy if exists movements_select on public.stock_movements;
create policy movements_select on public.stock_movements for select to authenticated
  using (store_id = public.current_store_id());

-- ----------------------------------------------------------------------------
-- RPCs. Errors use SQLSTATE 'SCxxx' so the app can show the message as-is:
--   SC401 not signed in / not an active member   SC403 not allowed for your role
--   SC404 not found                              SC409 conflict
--   SC422 invalid value
-- ----------------------------------------------------------------------------
create or replace function public.get_my_profile()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null then return null; end if;
  select jsonb_build_object(
    'user_id', u.user_id, 'store_id', u.store_id, 'full_name', u.full_name,
    'email', u.email, 'role', u.role, 'is_active', u.is_active,
    'store_name', s.store_name, 'store_address', s.address, 'store_contact', s.contact_number)
  into r
  from public.users u join public.stores s on s.store_id = u.store_id
  where u.user_id = auth.uid();
  return r;
end $$;

create or replace function public.check_store_code(p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.stores where store_code = upper(btrim(coalesce(p_code, ''))))
$$;

create or replace function public.get_store_code()
returns text language plpgsql stable security definer set search_path = public as $$
declare v_code text;
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'Only admins can see the store code.' using errcode = 'SC403';
  end if;
  select store_code into v_code from public.stores where store_id = public.current_store_id();
  return v_code;
end $$;

create or replace function public.regenerate_store_code()
returns text language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'Only admins can change the store code.' using errcode = 'SC403';
  end if;
  v_code := public.generate_store_code();
  update public.stores set store_code = v_code where store_id = public.current_store_id();
  return v_code;
end $$;

create or replace function public.get_product_costs()
returns table (product_id uuid, cost_price numeric) language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'Only admins can see cost prices.' using errcode = 'SC403';
  end if;
  return query
    select p.product_id, p.cost_price from public.products p
    where p.store_id = public.current_store_id();
end $$;

create or replace function public.report_top_movers(p_days integer default 30)
returns table (product_id uuid, product_name text, units_out bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'Only admins can view reports.' using errcode = 'SC403';
  end if;
  return query
    select p.product_id, p.product_name, sum(-m.quantity_change)::bigint as units_out
    from public.stock_movements m join public.products p on p.product_id = m.product_id
    where m.store_id = public.current_store_id()
      and m.movement_type = 'stock_out'
      and m.created_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
    group by p.product_id, p.product_name
    order by units_out desc, p.product_name
    limit 10;
end $$;

create or replace function public.record_stock_movement(
  p_product_id        uuid,
  p_type              public.movement_type,
  p_quantity          integer,
  p_remarks           text default null,
  p_client_request_id uuid default null
) returns public.stock_movements
language plpgsql security definer set search_path = public as $$
declare
  v_uid      uuid := auth.uid();
  v_user     public.users%rowtype;
  v_product  public.products%rowtype;
  v_existing public.stock_movements%rowtype;
  v_row      public.stock_movements%rowtype;
  v_remarks  text;
  v_change   integer;
  v_after    integer;
begin
  if v_uid is null then
    raise exception 'You need to sign in first.' using errcode = 'SC401';
  end if;
  select * into v_user from public.users where user_id = v_uid and is_active;
  if not found then
    raise exception 'Your account is deactivated or not part of a store.' using errcode = 'SC401';
  end if;
  if p_quantity is null or p_type is null then
    raise exception 'Quantity and movement type are required.' using errcode = 'SC422';
  end if;
  v_remarks := nullif(btrim(coalesce(p_remarks, '')), '');
  if v_remarks is not null and char_length(v_remarks) > 255 then
    raise exception 'Remarks must be 255 characters or fewer.' using errcode = 'SC422';
  end if;

  -- Lock the product row first: this serialises concurrent stock changes AND makes the
  -- idempotency check below race-free.
  select * into v_product from public.products
   where product_id = p_product_id and store_id = v_user.store_id
   for update;
  if not found then
    raise exception 'Item not found in your store.' using errcode = 'SC404';
  end if;

  if p_client_request_id is not null then
    select * into v_existing from public.stock_movements
     where store_id = v_user.store_id and client_request_id = p_client_request_id;
    if found then
      return v_existing;   -- retry of something already applied: change nothing
    end if;
  end if;

  if not v_product.is_active then
    raise exception 'This item is deactivated. Reactivate it before changing stock.' using errcode = 'SC409';
  end if;

  if p_type = 'adjustment' then
    if v_user.role <> 'admin' then
      raise exception 'Only admins can adjust stock.' using errcode = 'SC403';
    end if;
    if p_quantity = 0 then
      raise exception 'An adjustment must change the stock by at least 1.' using errcode = 'SC422';
    end if;
    if v_remarks is null then
      raise exception 'Remarks are required for a stock adjustment.' using errcode = 'SC422';
    end if;
    v_change := p_quantity;
  else
    if p_quantity <= 0 then
      raise exception 'Quantity must be a whole number greater than 0.' using errcode = 'SC422';
    end if;
    v_change := case when p_type = 'stock_in' then p_quantity else -p_quantity end;
  end if;

  if abs(v_change) > 1000000 then
    raise exception 'Quantity is too large.' using errcode = 'SC422';
  end if;
  v_after := v_product.quantity_on_hand + v_change;
  if v_after < 0 then
    raise exception 'Not enough stock: only % in stock.', v_product.quantity_on_hand using errcode = 'SC422';
  end if;
  if v_after > 1000000 then
    raise exception 'Stock can''t go above 1,000,000.' using errcode = 'SC422';
  end if;

  insert into public.stock_movements
    (store_id, product_id, user_id, movement_type, quantity_change, quantity_after, remarks, client_request_id)
  values
    (v_user.store_id, v_product.product_id, v_uid, p_type, v_change, v_after, v_remarks, p_client_request_id)
  returning * into v_row;

  update public.products set quantity_on_hand = v_after where product_id = v_product.product_id;
  return v_row;
end $$;

create or replace function public.set_member_role(p_user_id uuid, p_role public.user_role)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me     public.users%rowtype;
  v_target public.users%rowtype;
begin
  select * into v_me from public.users where user_id = auth.uid() and is_active;
  if not found or v_me.role <> 'admin' then
    raise exception 'Only admins can change roles.' using errcode = 'SC403';
  end if;
  select * into v_target from public.users where user_id = p_user_id and store_id = v_me.store_id;
  if not found then
    raise exception 'Member not found in your store.' using errcode = 'SC404';
  end if;
  if p_user_id = v_me.user_id then
    raise exception 'You can''t change your own role.' using errcode = 'SC403';
  end if;
  if v_target.role = 'admin' and p_role <> 'admin' and v_target.is_active
     and not exists (select 1 from public.users
                     where store_id = v_me.store_id and role = 'admin' and is_active and user_id <> p_user_id) then
    raise exception 'A store needs at least one active admin.' using errcode = 'SC409';
  end if;
  update public.users set role = p_role where user_id = p_user_id;
end $$;

create or replace function public.set_member_active(p_user_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me     public.users%rowtype;
  v_target public.users%rowtype;
begin
  select * into v_me from public.users where user_id = auth.uid() and is_active;
  if not found or v_me.role <> 'admin' then
    raise exception 'Only admins can activate or deactivate members.' using errcode = 'SC403';
  end if;
  select * into v_target from public.users where user_id = p_user_id and store_id = v_me.store_id;
  if not found then
    raise exception 'Member not found in your store.' using errcode = 'SC404';
  end if;
  if p_user_id = v_me.user_id then
    raise exception 'You can''t deactivate yourself.' using errcode = 'SC403';
  end if;
  if not p_active and v_target.role = 'admin' and v_target.is_active
     and not exists (select 1 from public.users
                     where store_id = v_me.store_id and role = 'admin' and is_active and user_id <> p_user_id) then
    raise exception 'A store needs at least one active admin.' using errcode = 'SC409';
  end if;
  update public.users set is_active = coalesce(p_active, true) where user_id = p_user_id;
end $$;

-- Sample data: keep in sync with lib/sample-data.ts
create or replace function public.load_sample_data()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_me      public.users%rowtype;
  r         record;
  v_cat     uuid;
  v_pid     uuid;
  v_added   integer := 0;
  v_skipped integer := 0;
begin
  select * into v_me from public.users where user_id = auth.uid() and is_active;
  if not found or v_me.role <> 'admin' then
    raise exception 'Only admins can load sample items.' using errcode = 'SC403';
  end if;

  insert into public.categories (store_id, category_name)
  select v_me.store_id, c from unnest(array['Peripherals','Cables & Adapters','Power','Storage','Audio & Video','Accessories']) c
  on conflict (store_id, category_name) do nothing;

  for r in
    select * from (values
      ('Wireless Mouse',        'WM-001', 'PROD-WM-001',  449::numeric,  300::numeric, 15, 5, 'Peripherals'),
      ('Mechanical Keyboard',   'KB-001', 'PROD-KB-001', 2499, 1700,  3, 5, 'Peripherals'),
      ('USB-C Hub',             'HB-001', 'PROD-HB-001', 1299,  850,  8, 5, 'Cables & Adapters'),
      ('Monitor Stand',         'MS-001', 'PROD-MS-001',  899,  550,  1, 5, 'Accessories'),
      ('Webcam HD',             'WC-001', 'PROD-WC-001', 1599, 1050, 22, 5, 'Audio & Video'),
      ('Laptop Sleeve 14-inch', 'LS-001', '2000000001005', 599, 350, 22, 5, 'Accessories'),
      ('HDMI Cable 2m',         'HC-001', '2000000001012', 249, 120, 40, 10, 'Cables & Adapters'),
      ('Power Bank 10000mAh',   'PB-001', '2000000001029', 1199, 780,  4, 5, 'Power'),
      ('Wireless Earbuds',      'EB-001', '2000000001036', 1899, 1250, 12, 5, 'Audio & Video'),
      ('USB Flash Drive 64GB',  'FD-001', '2000000001043', 349, 210,  0, 10, 'Storage'),
      ('Laptop Stand',          'LT-001', '2000000001050', 749, 480,  7, 5, 'Accessories'),
      ('Gaming Mouse Pad',      'MP-001', '2000000001067', 399, 220, 30, 10, 'Peripherals'),
      ('Ethernet Cable 5m',     'EC-001', '2000000001074', 199, 95,   2, 5, 'Cables & Adapters'),
      ('Phone Charger 20W',     'PC-001', '2000000001081', 549, 340, 18, 5, 'Power'),
      ('Portable SSD 500GB',    'SD-001', '2000000001098', 3499, 2600, 6, 3, 'Storage'),
      ('Webcam Cover',          'WV-001', '2000000001104', 79, 30,   55, 20, 'Accessories'),
      ('Bluetooth Keyboard',    'BK-001', '2000000001111', 1299, 880,  9, 5, 'Peripherals')
    ) as t(name, sku, barcode, price, cost, qty, reorder, cat)
  loop
    select category_id into v_cat from public.categories
     where store_id = v_me.store_id and category_name = r.cat;

    v_pid := null;
    insert into public.products
      (store_id, category_id, barcode, sku, product_name, unit_price, cost_price, quantity_on_hand, reorder_level)
    values
      (v_me.store_id, v_cat, r.barcode, r.sku, r.name, r.price, r.cost, r.qty, r.reorder)
    on conflict do nothing
    returning product_id into v_pid;

    if v_pid is null then
      v_skipped := v_skipped + 1;
    else
      v_added := v_added + 1;
      if r.qty > 0 then
        insert into public.stock_movements
          (store_id, product_id, user_id, movement_type, quantity_change, quantity_after, remarks)
        values (v_me.store_id, v_pid, v_me.user_id, 'stock_in', r.qty, r.qty, 'Opening stock (sample data)');
      end if;
    end if;
  end loop;

  return jsonb_build_object('added', v_added, 'skipped', v_skipped);
end $$;

-- One-off import of the v1 `inventory` table. Not callable from the app: run it from the SQL editor.
create or replace function public.migrate_legacy_inventory(p_store_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store   uuid;
  r         record;
  v_pid     uuid;
  v_added   integer := 0;
  v_skipped integer := 0;
begin
  select store_id into v_store from public.stores where store_code = upper(btrim(p_store_code));
  if v_store is null then
    raise exception 'No store with code %. Register an admin in the app first.', p_store_code;
  end if;
  if to_regclass('public.inventory_legacy') is null then
    raise exception 'public.inventory_legacy does not exist (nothing to migrate).';
  end if;

  for r in execute 'select name, sku, qr_code, stock_count, price from public.inventory_legacy order by updated_at, id' loop
    v_pid := null;
    insert into public.products
      (store_id, barcode, sku, product_name, unit_price, quantity_on_hand, reorder_level)
    values
      (v_store, btrim(r.qr_code), nullif(upper(btrim(r.sku)), ''), left(btrim(r.name), 100),
       r.price, r.stock_count, 10)
    on conflict do nothing
    returning product_id into v_pid;

    if v_pid is null then
      v_skipped := v_skipped + 1;
    else
      v_added := v_added + 1;
      if r.stock_count > 0 then
        insert into public.stock_movements
          (store_id, product_id, user_id, movement_type, quantity_change, quantity_after, remarks)
        values (v_store, v_pid, null, 'stock_in', r.stock_count, r.stock_count, 'Opening stock (migrated from v1)');
      end if;
    end if;
  end loop;

  return jsonb_build_object('added', v_added, 'skipped', v_skipped);
end $$;

-- ----------------------------------------------------------------------------
-- Function privileges: nothing is callable by default; open exactly what is needed.
-- ----------------------------------------------------------------------------
revoke all on function
  public.current_store_id(), public.current_user_role(), public.is_active_member(),
  public.products_before_write(), public.stock_movements_immutable(),
  public.generate_store_code(), public.handle_new_user(),
  public.get_my_profile(), public.check_store_code(text), public.get_store_code(),
  public.regenerate_store_code(), public.get_product_costs(), public.report_top_movers(integer),
  public.record_stock_movement(uuid, public.movement_type, integer, text, uuid),
  public.set_member_role(uuid, public.user_role), public.set_member_active(uuid, boolean),
  public.load_sample_data(), public.migrate_legacy_inventory(text)
  from public, anon, authenticated;

grant execute on function
  public.current_store_id(), public.current_user_role(), public.is_active_member(),
  public.get_my_profile(), public.get_store_code(), public.regenerate_store_code(),
  public.get_product_costs(), public.report_top_movers(integer),
  public.record_stock_movement(uuid, public.movement_type, integer, text, uuid),
  public.set_member_role(uuid, public.user_role), public.set_member_active(uuid, boolean),
  public.load_sample_data()
  to authenticated;

-- Sign-up screen asks this before creating the account (friendly "unknown store code" error).
grant execute on function public.check_store_code(text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Realtime: only the movements log is published. Products are NOT published because
-- realtime payloads contain every column and would leak cost_price to staff.
-- The app refreshes the product list when a movement for its store arrives.
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stock_movements') then
    alter publication supabase_realtime add table public.stock_movements;
  end if;
end $$;
