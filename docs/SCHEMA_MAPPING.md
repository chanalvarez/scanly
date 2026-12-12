# Schema mapping: paper → Supabase

The tables and columns use the names from the project paper's data dictionary. This page lists
every difference that Supabase/Postgres forced, plus the extras the app needs.

## Tables

| Paper table | Supabase table | Notes |
|---|---|---|
| stores | `public.stores` | same columns |
| users | `public.users` | `user_id` is also the key of `auth.users` |
| categories | `public.categories` | same columns |
| products | `public.products` | extra column `sku`; `cost_price`/`quantity_on_hand` are access-restricted |
| stock_movements | `public.stock_movements` | extra column `client_request_id` |

## Columns

| Table | Column | Type | Rules |
|---|---|---|---|
| stores | `store_id` | uuid PK, default `gen_random_uuid()` | |
| | `store_name` | text not null | 1–100 chars |
| | `store_code` | text unique not null | `SCN-XXXX`, uppercase, alphabet without `0 O 1 I`; not readable by staff (admins use `get_store_code()`) |
| | `address` | text null | ≤ 255 |
| | `contact_number` | text null | ≤ 20 |
| | `created_at` | timestamptz default now() | |
| users | `user_id` | uuid PK → `auth.users(id)` on delete cascade | |
| | `store_id` | uuid not null → stores on delete cascade | |
| | `full_name` | text not null | 1–100 |
| | `email` | text not null | copied from auth, display only |
| | `role` | `user_role` enum (`admin`, `staff`) default `staff` | only changed by `set_member_role()` |
| | `is_active` | boolean default true | only changed by `set_member_active()` |
| | `created_at` | timestamptz | |
| categories | `category_id` | uuid PK | |
| | `store_id` | uuid → stores on delete cascade | |
| | `category_name` | text not null | 1–80, `unique (store_id, category_name)` |
| products | `product_id` | uuid PK | |
| | `store_id` | uuid → stores on delete cascade | |
| | `category_id` | uuid null → categories on delete **set null** | must belong to the same store (trigger) |
| | `barcode` | text not null | 1–64, `unique (store_id, barcode)` |
| | `sku` | text null | ≤ 40, stored uppercase, unique per store where not null |
| | `product_name` | text not null | 1–100 |
| | `unit_price` | numeric(10,2) not null | 0 … 10,000,000 |
| | `cost_price` | numeric(10,2) null | ≥ 0; **not selectable by API roles**, admins read it via `get_product_costs()` |
| | `quantity_on_hand` | int not null default 0 | 0 … 1,000,000; **not insertable/updatable by API roles**, only `record_stock_movement()` changes it |
| | `reorder_level` | int not null default 10 | 0 … 1,000,000 |
| | `is_active` | boolean default true | products are deactivated, never deleted |
| | `created_at`, `updated_at` | timestamptz | `updated_at` set by trigger |
| stock_movements | `movement_id` | bigint generated always as identity PK | |
| | `store_id` | uuid → stores on delete cascade | |
| | `product_id` | uuid → products on delete **restrict** | |
| | `user_id` | uuid null → users on delete **set null** | null for migrated rows and deleted members |
| | `movement_type` | `movement_type` enum (`stock_in`, `stock_out`, `adjustment`) | |
| | `quantity_change` | int not null, ≠ 0 | `stock_in` > 0, `stock_out` < 0 |
| | `quantity_after` | int not null, ≥ 0 | |
| | `remarks` | text null | ≤ 255, **required** for adjustments (check constraint) |
| | `client_request_id` | uuid null | offline de-duplication, `unique (store_id, client_request_id)` |
| | `created_at` | timestamptz | |

## Differences from the MySQL design

| Paper (MySQL) | Supabase (Postgres) | Why |
|---|---|---|
| `INT AUTO_INCREMENT` keys | `uuid` keys (`gen_random_uuid()`) | Supabase Auth identifies users by uuid; uuids also make label QR links unguessable. `movement_id` stays a sequential integer (`bigint identity`). |
| `users.password_hash` | *(no column)* | Supabase Auth stores passwords hashed with bcrypt in `auth.users`. The app never sees or stores a password. |
| (no `sku`) | `products.sku` optional | The existing app already used SKUs. |
| `ENUM(...)` | Postgres enums `user_role`, `movement_type` | Same idea, different syntax. |
| (no offline concept) | `stock_movements.client_request_id` | Makes offline retries idempotent. |
| `DECIMAL(10,2)` | `numeric(10,2)` | Same. |
| `TINYINT(1)` | `boolean` | Same. |
| (database privileges) | Row Level Security + column privileges + `security definer` functions | Supabase exposes the database to the browser, so access rules must live in the database itself. |

## Cascade rules (as in the paper, verified by `supabase/tests`)

* Delete a **store** → its users, categories, products and movements are deleted (movements are removed through the foreign key cascade; the immutability trigger allows that and nothing else).
* Delete a **category** → products keep existing, `category_id` becomes null.
* Delete a **product** that has movements → refused (`ON DELETE RESTRICT`). The app deactivates products instead.
* Delete a **user** (auth account) → the profile row goes too; their movements stay with `user_id = null`.

## Functions (RPCs)

| Function | Who | Purpose |
|---|---|---|
| `record_stock_movement(product, type, qty, remarks, client_request_id)` | active members (adjustment: admin) | The only way stock changes. Atomic, idempotent, never below 0 or above 1,000,000. |
| `get_my_profile()` | signed-in | Profile + store info, also tells deactivated users why they're locked out. |
| `check_store_code(code)` | anon + signed-in | Friendly check at sign-up. |
| `get_store_code()`, `regenerate_store_code()` | admin | Share / rotate the join code. |
| `set_member_role(user, role)`, `set_member_active(user, active)` | admin | Team management; cannot target yourself; last active admin is protected. |
| `get_product_costs()` | admin | Cost prices. |
| `report_top_movers(days)` | admin | Top 10 sold products. |
| `load_sample_data()` | admin | 17 demo products + categories, idempotent. |
| `migrate_legacy_inventory(store_code)` | SQL editor only | Imports the v1 `inventory_legacy` rows. |
