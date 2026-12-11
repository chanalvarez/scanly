-- Scanly inventory table
-- Run this in your Supabase SQL editor:
-- https://supabase.com/dashboard/project/<your-project>/sql
--
-- This script is safe to run more than once (it only creates what is missing).
-- Sample products live in supabase/seed.sql (or tap "Load sample items" in the app).

create table if not exists inventory (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  sku         text unique not null,
  qr_code     text unique not null,   -- stores the barcode value (EAN/UPC/Code 128/QR)
  stock_count integer not null default 0,
  price       numeric(10,2) not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Guardrails: reject bad data even if it bypasses the app.
-- (If an existing row already breaks a rule, fix that row first, then re-run.)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'inventory_stock_count_check') then
    alter table inventory add constraint inventory_stock_count_check
      check (stock_count >= 0 and stock_count <= 1000000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inventory_price_check') then
    alter table inventory add constraint inventory_price_check
      check (price >= 0 and price <= 10000000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inventory_text_check') then
    alter table inventory add constraint inventory_text_check
      check (
        length(btrim(name)) between 1 and 100
        and length(btrim(sku)) between 1 and 40
        and length(btrim(qr_code)) between 1 and 64
      );
  end if;
end $$;

-- Auto-update updated_at on row change
create or replace function update_updated_at_column()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists inventory_updated_at on inventory;
create trigger inventory_updated_at
  before update on inventory
  for each row execute function update_updated_at_column();

-- Enable Row Level Security (optional but recommended)
alter table inventory enable row level security;

-- Allow public read/insert/update (adjust for your auth requirements).
-- There is deliberately no delete policy: the app never deletes products.
drop policy if exists "Public can read inventory" on inventory;
create policy "Public can read inventory"
  on inventory for select using (true);

drop policy if exists "Public can insert inventory" on inventory;
create policy "Public can insert inventory"
  on inventory for insert with check (true);

drop policy if exists "Public can update inventory" on inventory;
create policy "Public can update inventory"
  on inventory for update using (true);

-- Enable real-time so the dashboard updates live across all connected staff
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'inventory'
  ) then
    alter publication supabase_realtime add table inventory;
  end if;
end $$;
