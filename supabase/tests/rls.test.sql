-- Scanly v2 SQL tests. Run with supabase/tests/run.sh (needs Docker).
-- Every check raises an exception on failure, so a clean run means everything passed.
\set ON_ERROR_STOP on
set client_min_messages = notice;

create schema if not exists t;
grant usage on schema t to public;

create or replace function t.as_user(p_id uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', p_id::text, false);   -- older auth.uid() implementations read this
  set role authenticated;
end $$;

create or replace function t.as_anon() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  perform set_config('request.jwt.claim.sub', '', false);
  set role anon;
end $$;

create or replace function t.as_db() returns void language plpgsql as $$
begin reset role; end $$;

create or replace function t.pass(p_label text) returns void language plpgsql as $$
begin raise notice 'PASS  %', p_label; end $$;

-- statement must fail; optionally with a given SQLSTATE
create or replace function t.fails(p_sql text, p_label text, p_state text default null) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if p_state is not null and sqlstate <> p_state then
      raise exception 'FAIL  %: expected SQLSTATE % but got % (%)', p_label, p_state, sqlstate, sqlerrm;
    end if;
    perform t.pass(p_label);
    return;
  end;
  raise exception 'FAIL  %: statement succeeded but should have failed', p_label;
end $$;

-- statement must succeed
create or replace function t.ok(p_sql text, p_label text) returns void language plpgsql as $$
begin
  execute p_sql;
  perform t.pass(p_label);
exception when others then
  raise exception 'FAIL  %: unexpected error % (%)', p_label, sqlstate, sqlerrm;
end $$;

-- query returning one integer must equal p_expected
create or replace function t.count_is(p_sql text, p_expected bigint, p_label text) returns void language plpgsql as $$
declare v bigint;
begin
  execute p_sql into v;
  if v is distinct from p_expected then
    raise exception 'FAIL  %: expected % but got %', p_label, p_expected, v;
  end if;
  perform t.pass(p_label);
end $$;

-- ---------------------------------------------------------------------------
-- Fixtures: sign up through auth.users so the real trigger runs
-- ---------------------------------------------------------------------------
create or replace function t.signup(p_id uuid, p_email text, p_meta jsonb) returns void language plpgsql as $$
begin
  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values (p_id, p_email, p_meta, 'authenticated', 'authenticated');
end $$;

select t.as_db();

-- Fixed ids
\set a_admin '00000000-0000-0000-0000-0000000000a1'
\set a_staff '00000000-0000-0000-0000-0000000000a2'
\set b_admin '00000000-0000-0000-0000-0000000000b1'
\set b_staff '00000000-0000-0000-0000-0000000000b2'

select t.signup(:'a_admin', 'a1@test.dev', '{"mode":"create_store","full_name":"Ana Admin","store_name":"Store A"}');
select t.signup(:'b_admin', 'b1@test.dev', '{"mode":"create_store","full_name":"Ben Admin","store_name":"Store B","address":"B street","contact_number":"0917"}');

do $$
declare ca text; cb text;
begin
  select store_code into ca from public.stores where store_name = 'Store A';
  select store_code into cb from public.stores where store_name = 'Store B';
  perform t.signup('00000000-0000-0000-0000-0000000000a2', 'a2@test.dev',
    jsonb_build_object('mode','join','full_name','Al Staff','store_code', lower(ca)));
  -- a client that tries to smuggle in a role/store while joining still gets plain staff of the code's store
  perform t.signup('00000000-0000-0000-0000-0000000000b2', 'b2@test.dev',
    jsonb_build_object('mode','join','full_name','Bea Staff','store_code', cb, 'role','admin','is_active',true,
                       'store_id', (select store_id from public.stores where store_name='Store A')));
end $$;

-- ===== sign-up trigger =====
select t.count_is($$select count(*) from public.users where user_id = '00000000-0000-0000-0000-0000000000a1' and role = 'admin'$$, 1, 'create_store -> admin');
select t.count_is($$select count(*) from public.users where user_id = '00000000-0000-0000-0000-0000000000a2' and role = 'staff'$$, 1, 'join -> staff');
select t.count_is($$select count(*) from public.users u join public.stores s using (store_id) where u.user_id = '00000000-0000-0000-0000-0000000000b2' and s.store_name = 'Store B' and u.role = 'staff'$$, 1, 'join with smuggled role/store_id is still staff of the coded store');
select t.count_is($$select count(*) from public.stores where store_code ~ '^SCN-[A-HJ-NP-Z2-9]{4}$'$$, 2, 'store codes use the safe alphabet');
select t.fails($$select t.signup(gen_random_uuid(), 'x@test.dev', '{"mode":"join","full_name":"X","store_code":"SCN-ZZZZ"}')$$, 'unknown store code rejected');
select t.fails($$select t.signup(gen_random_uuid(), 'y@test.dev', '{"full_name":"Y"}')$$, 'missing mode rejected');
select t.fails($$select t.signup(gen_random_uuid(), 'z@test.dev', '{"mode":"admin","full_name":"Z"}')$$, 'unknown mode rejected');
select t.fails($$select t.signup(gen_random_uuid(), 'w@test.dev', '{"mode":"create_store","full_name":"W"}')$$, 'create_store without store name rejected');
select t.count_is($$select count(*) from public.stores$$, 2, 'failed sign-ups leave no orphan stores');
select t.count_is($$select count(*) from public.users where user_id in ('00000000-0000-0000-0000-0000000000a1') and email = 'a1@test.dev'$$, 1, 'email copied from auth');

-- Seed catalogue (as DB owner)
do $$
declare sa uuid; sb uuid; ca uuid; pa uuid; pb uuid;
begin
  select store_id into sa from public.stores where store_name='Store A';
  select store_id into sb from public.stores where store_name='Store B';
  insert into public.categories (store_id, category_name) values (sa,'Drinks') returning category_id into ca;
  insert into public.categories (store_id, category_name) values (sb,'Snacks');
  insert into public.products (store_id, category_id, barcode, sku, product_name, unit_price, cost_price, reorder_level)
    values (sa, ca, '4800000000017', 'cola-1', 'Cola', 25, 15, 5) returning product_id into pa;
  insert into public.products (store_id, barcode, sku, product_name, unit_price, cost_price)
    values (sb, '4800000000024', 'chip-1', 'Chips', 12, 7) returning product_id into pb;
  perform set_config('t.pa', pa::text, false);
  perform set_config('t.pb', pb::text, false);
end $$;

select t.count_is($$select count(*) from public.products where sku = 'COLA-1'$$, 1, 'SKU is stored uppercase');
select t.fails($$insert into public.products (store_id, barcode, product_name, unit_price) select store_id, '4800000000017', 'Dup', 1 from public.stores where store_name='Store A'$$, 'duplicate barcode in a store rejected', '23505');
select t.ok($$insert into public.products (store_id, barcode, product_name, unit_price) select store_id, '4800000000017', 'Same barcode other store', 1 from public.stores where store_name='Store B'$$, 'same barcode allowed in another store');
select t.fails($$insert into public.products (store_id, barcode, sku, product_name, unit_price) select store_id, 'X1', 'COLA-1', 'Dup sku', 1 from public.stores where store_name='Store A'$$, 'duplicate SKU in a store rejected', '23505');
select t.ok($$insert into public.products (store_id, barcode, product_name, unit_price) select store_id, 'N1', 'No sku 1', 1 from public.stores where store_name='Store A'$$, 'products without SKU allowed');
select t.ok($$insert into public.products (store_id, barcode, product_name, unit_price) select store_id, 'N2', 'No sku 2', 1 from public.stores where store_name='Store A'$$, 'several products without SKU allowed');
select t.fails($$insert into public.products (store_id, barcode, product_name, unit_price) select store_id, 'N3', 'Too dear', 10000001 from public.stores where store_name='Store A'$$, 'price above limit rejected', '23514');
select t.fails($$insert into public.products (store_id, barcode, product_name, unit_price) select store_id, 'N4', 'Negative', -1 from public.stores where store_name='Store A'$$, 'negative price rejected', '23514');
select t.fails($$insert into public.categories (store_id, category_name) select store_id, 'Drinks' from public.stores where store_name='Store A'$$, 'duplicate category in a store rejected', '23505');
select t.fails($$insert into public.products (store_id, category_id, barcode, product_name, unit_price) select a.store_id, c.category_id, 'N5', 'Cross cat', 1 from public.stores a, public.categories c where a.store_name='Store A' and c.category_name='Snacks'$$, 'category from another store rejected', 'SC422');

-- ===== anon has nothing =====
select t.as_anon();
select t.fails($$select * from public.stores$$, 'anon cannot read stores', '42501');
select t.fails($$select * from public.users$$, 'anon cannot read users', '42501');
select t.fails($$select * from public.categories$$, 'anon cannot read categories', '42501');
select t.fails($$select product_id from public.products$$, 'anon cannot read products', '42501');
select t.fails($$select * from public.stock_movements$$, 'anon cannot read movements', '42501');
select t.fails($$insert into public.categories (store_id, category_name) values (gen_random_uuid(),'x')$$, 'anon cannot insert', '42501');
select t.fails($$select public.record_stock_movement(gen_random_uuid(),'stock_in',1)$$, 'anon cannot record movements', '42501');
select t.fails($$select public.get_my_profile()$$, 'anon cannot call get_my_profile', '42501');
select t.fails($$select public.load_sample_data()$$, 'anon cannot load sample data', '42501');
select t.fails($$select public.migrate_legacy_inventory('SCN-AAAA')$$, 'anon cannot run legacy migration', '42501');
select t.ok($$select public.check_store_code('SCN-AAAA')$$, 'anon can call check_store_code');
do $$ begin
  if (select public.check_store_code((select 'x'))) then raise exception 'FAIL check_store_code(x) should be false'; end if;
end $$;

-- ===== authenticated cannot run the one-off migration or internal helpers =====
select t.as_user(:'a_admin');
select t.fails($$select public.migrate_legacy_inventory('SCN-AAAA')$$, 'authenticated cannot run legacy migration', '42501');
select t.fails($$select public.generate_store_code()$$, 'authenticated cannot call generate_store_code', '42501');

-- ===== cross-store isolation (Store A admin looking at everything) =====
select t.count_is($$select count(*) from public.stores$$, 1, 'A admin sees only own store');
select t.count_is($$select count(*) from public.users$$, 2, 'A admin sees only own store members');
select t.count_is($$select count(*) from public.categories where category_name = 'Snacks'$$, 0, 'A admin cannot see B categories');
select t.count_is($$select count(*) from public.products where product_name in ('Chips','Same barcode other store')$$, 0, 'A admin cannot see B products');
do $$
declare sb uuid;
begin
  reset role; select store_id into sb from public.stores where store_name='Store B';
  perform t.as_user('00000000-0000-0000-0000-0000000000a1');
  perform t.fails(format($f$insert into public.products (store_id, barcode, product_name, unit_price) values (%L,'HACK','Hack',1)$f$, sb), 'A admin cannot insert a product into store B', '42501');
  perform t.fails(format($f$insert into public.categories (store_id, category_name) values (%L,'Hack')$f$, sb), 'A admin cannot insert a category into store B', '42501');
  perform t.count_is(format($f$with u as (update public.stores set store_name='Pwned' where store_id=%L returning 1) select count(*) from u$f$, sb), 0, 'A admin cannot rename store B');
  perform t.count_is(format($f$with u as (update public.products set product_name='Pwned' where product_id=%L returning 1) select count(*) from u$f$, current_setting('t.pb')), 0, 'A admin cannot edit a B product');
  perform t.count_is(format($f$with d as (delete from public.categories where store_id=%L returning 1) select count(*) from d$f$, sb), 0, 'A admin cannot delete B categories');
  perform t.fails(format($f$select public.record_stock_movement(%L,'stock_in',5)$f$, current_setting('t.pb')), 'A admin cannot move stock of a B product', 'SC404');
  perform t.fails(format($f$select public.set_member_role('00000000-0000-0000-0000-0000000000b2','admin')$f$), 'A admin cannot change a B member role', 'SC404');
  perform t.fails(format($f$select public.set_member_active('00000000-0000-0000-0000-0000000000b2',false)$f$), 'A admin cannot deactivate a B member', 'SC404');
end $$;

-- ===== admin privileges =====
select t.ok($$update public.products set product_name = 'Cola 500ml', unit_price = 30 where product_id = current_setting('t.pa')::uuid$$, 'admin can edit a product');
select t.fails($$select cost_price from public.products$$, 'admin cannot read cost_price directly', '42501');
select t.fails($$select * from public.products$$, 'select * on products is refused (cost_price)', '42501');
select t.count_is($$select count(*) from public.get_product_costs() where cost_price = 15$$, 1, 'admin reads costs through get_product_costs()');
select t.fails($$update public.products set quantity_on_hand = 999 where product_id = current_setting('t.pa')::uuid$$, 'admin cannot write quantity_on_hand', '42501');
select t.fails($$insert into public.products (store_id, barcode, product_name, unit_price, quantity_on_hand) select store_id,'QQ','Q',1,50 from public.stores$$, 'admin cannot insert quantity_on_hand', '42501');
select t.fails($$delete from public.products where product_id = current_setting('t.pa')::uuid$$, 'nobody can delete products', '42501');
select t.fails($$update public.products set store_id = gen_random_uuid() where product_id = current_setting('t.pa')::uuid$$, 'store_id of a product cannot be changed', '42501');
select t.ok($$insert into public.categories (store_id, category_name) select store_id,'Snacks' from public.stores$$, 'admin can add a category');
select t.ok($$update public.categories set category_name = 'Sodas' where category_name = 'Drinks'$$, 'admin can rename a category');
select t.ok($$update public.stores set address = 'New address' where true$$, 'admin can edit store details');
select t.fails($$update public.stores set store_code = 'SCN-AAAA'$$, 'store_code cannot be written directly', '42501');
select t.fails($$select store_code from public.stores$$, 'store_code cannot be read directly', '42501');
select t.count_is($$select count(*) from (select public.get_store_code()) s where public.get_store_code() ~ '^SCN-'$$, 1, 'admin can read the store code via RPC');
select t.fails($$delete from public.stores$$, 'clients cannot delete stores', '42501');
select t.fails($$insert into public.stores (store_name, store_code) values ('x','SCN-AAAA')$$, 'clients cannot insert stores', '42501');
select t.fails($$insert into public.users (user_id, store_id, full_name, email) select gen_random_uuid(), store_id, 'x', 'x' from public.stores$$, 'clients cannot insert users', '42501');
select t.fails($$delete from public.users$$, 'clients cannot delete users', '42501');
select t.fails($$update public.users set role = 'admin'$$, 'users cannot update role directly', '42501');
select t.fails($$update public.users set store_id = gen_random_uuid()$$, 'users cannot move themselves to another store', '42501');
select t.ok($$update public.users set full_name = 'Ana A. Admin' where user_id = '00000000-0000-0000-0000-0000000000a1'$$, 'user can update own full_name');
select t.count_is($$with u as (update public.users set full_name = 'Renamed by admin' where user_id = '00000000-0000-0000-0000-0000000000a2' returning 1) select count(*) from u$$, 0, 'user cannot update someone else full_name');

-- ===== stock movements: rules =====
do $$
declare pa text := current_setting('t.pa'); m public.stock_movements;
begin
  perform t.as_user('00000000-0000-0000-0000-0000000000a1');
  m := public.record_stock_movement(pa::uuid, 'stock_in', 20, 'delivery');
  if m.quantity_after <> 20 or m.quantity_change <> 20 then raise exception 'FAIL stock_in result %', m; end if;
  perform t.pass('stock_in applies and returns quantity_after');
  m := public.record_stock_movement(pa::uuid, 'stock_out', 5);
  if m.quantity_after <> 15 or m.quantity_change <> -5 then raise exception 'FAIL stock_out result %', m; end if;
  perform t.pass('stock_out stores a negative change');
  perform t.count_is(format('select quantity_on_hand from public.products where product_id=%L', pa), 15, 'quantity_on_hand follows the movements');
  perform t.fails(format($f$select public.record_stock_movement(%L,'stock_out',16)$f$, pa), 'stock cannot go negative', 'SC422');
  perform t.fails(format($f$select public.record_stock_movement(%L,'stock_in',1000000)$f$, pa), 'stock cannot exceed 1,000,000', 'SC422');
  perform t.fails(format($f$select public.record_stock_movement(%L,'stock_in',0)$f$, pa), 'stock_in of 0 rejected', 'SC422');
  perform t.fails(format($f$select public.record_stock_movement(%L,'stock_out',-3)$f$, pa), 'negative quantity rejected', 'SC422');
  perform t.fails(format($f$select public.record_stock_movement(%L,'adjustment',-2)$f$, pa), 'adjustment without remarks rejected', 'SC422');
  perform t.fails(format($f$select public.record_stock_movement(%L,'adjustment',-2,'   ')$f$, pa), 'adjustment with blank remarks rejected', 'SC422');
  perform t.fails(format($f$select public.record_stock_movement(%L,'adjustment',0,'zero')$f$, pa), 'adjustment of 0 rejected', 'SC422');
  perform t.fails(format($f$select public.record_stock_movement(%L,'adjustment',-16,'too many')$f$, pa), 'adjustment cannot make stock negative', 'SC422');
  m := public.record_stock_movement(pa::uuid, 'adjustment', -2, 'broken bottles');
  if m.quantity_after <> 13 then raise exception 'FAIL adjustment result %', m; end if;
  perform t.pass('admin adjustment with remarks works (signed delta)');
  perform t.fails(format($f$select public.record_stock_movement(gen_random_uuid(),'stock_in',1)$f$), 'unknown product rejected', 'SC404');
  perform t.fails(format($f$insert into public.stock_movements (store_id, product_id, movement_type, quantity_change, quantity_after) select store_id, product_id, 'stock_in', 1, 1 from public.products limit 1$f$), 'clients cannot insert movements directly', '42501');
end $$;

-- idempotency
do $$
declare pa uuid := current_setting('t.pa')::uuid; rid uuid := gen_random_uuid(); m1 public.stock_movements; m2 public.stock_movements; q int;
begin
  perform t.as_user('00000000-0000-0000-0000-0000000000a1');
  m1 := public.record_stock_movement(pa, 'stock_out', 3, null, rid);
  m2 := public.record_stock_movement(pa, 'stock_out', 3, null, rid);
  select quantity_on_hand into q from public.products where product_id = pa;
  if m1.movement_id <> m2.movement_id then raise exception 'FAIL retry created a second movement'; end if;
  if q <> 10 then raise exception 'FAIL retry changed stock twice (now %)', q; end if;
  perform t.pass('client_request_id is idempotent (one movement, stock changed once)');
  -- even when the retry would no longer be valid (e.g. now below zero) it just returns the original
  perform public.record_stock_movement(pa, 'stock_out', 10);
  m2 := public.record_stock_movement(pa, 'stock_out', 3, null, rid);
  if m2.movement_id <> m1.movement_id then raise exception 'FAIL idempotent replay after the fact'; end if;
  perform t.pass('replaying an applied request later still returns the original');
  perform public.record_stock_movement(pa, 'stock_in', 10);
end $$;

-- ===== staff (store A) =====
select t.as_user(:'a_staff');
select t.count_is($$select count(*) from public.products where store_id <> (select store_id from public.users where user_id = auth.uid())$$, 0, 'staff sees only own store products');
select t.fails($$select cost_price from public.products$$, 'staff cannot read cost_price', '42501');
select t.fails($$select * from public.products$$, 'staff select * is refused', '42501');
select t.fails($$select * from public.get_product_costs()$$, 'staff cannot call get_product_costs', 'SC403');
select t.fails($$select public.get_store_code()$$, 'staff cannot read the store code', 'SC403');
select t.fails($$select store_code from public.stores$$, 'staff cannot select store_code', '42501');
select t.fails($$select public.regenerate_store_code()$$, 'staff cannot regenerate the store code', 'SC403');
select t.fails($$select public.report_top_movers(30)$$, 'staff cannot run reports', 'SC403');
select t.count_is($$with u as (update public.products set product_name = 'Hacked' returning 1) select count(*) from u$$, 0, 'staff cannot edit products (RLS hides all rows)');
select t.fails($$update public.products set quantity_on_hand = 1000$$, 'staff cannot write quantity_on_hand', '42501');
select t.count_is($$with u as (update public.products set cost_price = 1 returning 1) select count(*) from u$$, 0, 'staff cannot write cost_price (RLS hides all rows)');
select t.fails($$insert into public.products (store_id, barcode, product_name, unit_price) select store_id,'S1','S',1 from public.stores$$, 'staff cannot insert products', '42501');
select t.fails($$insert into public.categories (store_id, category_name) select store_id,'S' from public.stores$$, 'staff cannot insert categories', '42501');
select t.count_is($$with u as (update public.categories set category_name = 'Hacked' returning 1) select count(*) from u$$, 0, 'staff cannot rename categories');
select t.count_is($$with d as (delete from public.categories returning 1) select count(*) from d$$, 0, 'staff cannot delete categories');
select t.count_is($$with u as (update public.stores set store_name = 'Hacked' returning 1) select count(*) from u$$, 0, 'staff cannot edit the store');
select t.fails($$update public.users set role = 'admin' where user_id = auth.uid()$$, 'staff cannot promote themselves', '42501');
select t.fails($$select public.set_member_role(auth.uid(), 'admin')$$, 'staff cannot call set_member_role', 'SC403');
select t.fails($$select public.set_member_active('00000000-0000-0000-0000-0000000000a1', false)$$, 'staff cannot call set_member_active', 'SC403');
select t.fails($$select public.load_sample_data()$$, 'staff cannot load sample data', 'SC403');
select t.ok($$select public.record_stock_movement(current_setting('t.pa')::uuid, 'stock_in', 4, 'staff restock')$$, 'staff can stock in');
select t.ok($$select public.record_stock_movement(current_setting('t.pa')::uuid, 'stock_out', 2)$$, 'staff can stock out');
select t.fails($$select public.record_stock_movement(current_setting('t.pa')::uuid, 'adjustment', 5, 'nope')$$, 'staff cannot adjust stock', 'SC403');
select t.count_is($$select count(*) from public.stock_movements where product_id = current_setting('t.pa')::uuid$$, 8, 'staff can read the item history');
select t.ok($$update public.users set full_name = 'Al S.' where user_id = auth.uid()$$, 'staff can update own name');

-- ===== admin can manage the team =====
select t.as_user(:'a_admin');
select t.fails($$select public.set_member_role(auth.uid(), 'staff')$$, 'admin cannot change own role', 'SC403');
select t.fails($$select public.set_member_active(auth.uid(), false)$$, 'admin cannot deactivate self', 'SC403');
select t.ok($$select public.set_member_role('00000000-0000-0000-0000-0000000000a2', 'admin')$$, 'admin can promote staff');
select t.ok($$select public.set_member_role('00000000-0000-0000-0000-0000000000a2', 'staff')$$, 'admin can demote another admin');

-- last-admin protection: a second admin removes the first, then the only remaining admin is protected
select t.as_db();
update public.users set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000a2';
select t.as_user(:'a_staff');   -- now an admin
select t.ok($$select public.set_member_role('00000000-0000-0000-0000-0000000000a1', 'staff')$$, 'second admin can demote the first');
select t.fails($$select public.set_member_role(auth.uid(), 'staff')$$, 'last admin cannot demote self', 'SC403');
select t.as_db();
-- simulate the guard directly: the only active admin is the target and the caller is also "me"? (unreachable via API; check the rule with a deactivated caller)
update public.users set role = 'staff' where user_id = '00000000-0000-0000-0000-0000000000a2';
update public.users set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000a1';

-- ===== deactivated user =====
select t.as_user(:'a_admin');
select t.ok($$select public.set_member_active('00000000-0000-0000-0000-0000000000a2', false)$$, 'admin can deactivate a member');
select t.as_user(:'a_staff');
select t.count_is($$select count(*) from public.products$$, 0, 'deactivated user sees no products');
select t.count_is($$select count(*) from public.stores$$, 0, 'deactivated user sees no store');
select t.count_is($$select count(*) from public.users$$, 0, 'deactivated user sees no members');
select t.count_is($$select count(*) from public.stock_movements$$, 0, 'deactivated user sees no movements');
select t.fails($$select public.record_stock_movement(current_setting('t.pa')::uuid, 'stock_in', 1)$$, 'deactivated user cannot move stock', 'SC401');
select t.count_is($$with u as (update public.users set full_name = 'x' where user_id = auth.uid() returning 1) select count(*) from u$$, 0, 'deactivated user cannot update own profile');
select t.count_is($$select count(*) from (select public.get_my_profile() p) s where (p->>'is_active')::boolean = false$$, 1, 'get_my_profile tells a deactivated user why');
select t.as_user(:'a_admin');
select t.ok($$select public.set_member_active('00000000-0000-0000-0000-0000000000a2', true)$$, 'admin can reactivate');

-- ===== deactivated admin loses admin rights =====
select t.as_db();
update public.users set is_active = false where user_id = '00000000-0000-0000-0000-0000000000a1';
select t.as_user(:'a_admin');
select t.count_is($$select count(*) from public.products$$, 0, 'deactivated admin sees nothing');
select t.fails($$select public.set_member_role('00000000-0000-0000-0000-0000000000a2','admin')$$, 'deactivated admin cannot manage the team', 'SC403');
select t.as_db();
update public.users set is_active = true where user_id = '00000000-0000-0000-0000-0000000000a1';

-- ===== inactive products =====
select t.as_user(:'a_admin');
select t.ok($$update public.products set is_active = false where product_id = current_setting('t.pa')::uuid$$, 'admin can deactivate a product');
select t.fails($$select public.record_stock_movement(current_setting('t.pa')::uuid, 'stock_in', 1)$$, 'cannot move stock of an inactive product', 'SC409');
select t.as_user(:'a_staff');
select t.count_is($$select count(*) from public.products where product_id = current_setting('t.pa')::uuid$$, 0, 'staff cannot see inactive products');
select t.as_user(:'a_admin');
select t.count_is($$select count(*) from public.products where product_id = current_setting('t.pa')::uuid$$, 1, 'admin still sees inactive products');
select t.ok($$update public.products set is_active = true where product_id = current_setting('t.pa')::uuid$$, 'admin can reactivate a product');

-- ===== immutable log =====
select t.as_user(:'a_admin');
select t.fails($$update public.stock_movements set remarks = 'edited'$$, 'clients cannot update movements', '42501');
select t.fails($$delete from public.stock_movements$$, 'clients cannot delete movements', '42501');
select t.as_db();
select t.fails($$update public.stock_movements set quantity_after = 999$$, 'even the DB owner cannot update a movement', 'SC403');
select t.fails($$delete from public.stock_movements where movement_id = (select min(movement_id) from public.stock_movements)$$, 'even the DB owner cannot delete a movement', 'SC403');
select t.fails($$delete from public.products where product_id = current_setting('t.pa')::uuid$$, 'a product with history cannot be deleted (RESTRICT)', '23503');
select t.fails($$insert into public.stock_movements (store_id, product_id, movement_type, quantity_change, quantity_after) select store_id, product_id, 'stock_in', -1, 1 from public.products limit 1$$, 'stock_in must be positive', '23514');
select t.fails($$insert into public.stock_movements (store_id, product_id, movement_type, quantity_change, quantity_after) select store_id, product_id, 'stock_out', 1, 1 from public.products limit 1$$, 'stock_out must be negative', '23514');
select t.fails($$insert into public.stock_movements (store_id, product_id, movement_type, quantity_change, quantity_after) select store_id, product_id, 'adjustment', 1, 1 from public.products limit 1$$, 'adjustment requires remarks (constraint)', '23514');

-- cascade: deleting a whole store still works (movements removed by FK cascade, user_id set null on user delete)
select t.signup('00000000-0000-0000-0000-0000000000c1', 'c1@test.dev', '{"mode":"create_store","full_name":"Cy Admin","store_name":"Store C"}');
do $$
declare sc uuid; pc uuid;
begin
  select store_id into sc from public.stores where store_name = 'Store C';
  insert into public.products (store_id, barcode, product_name, unit_price) values (sc, 'C-1', 'C item', 5) returning product_id into pc;
  perform t.as_user('00000000-0000-0000-0000-0000000000c1');
  perform public.record_stock_movement(pc, 'stock_in', 7, 'open');
  perform public.record_stock_movement(pc, 'stock_out', 2);
  reset role;
end $$;
select t.count_is($$select count(*) from public.stock_movements m join public.stores s using (store_id) where s.store_name='Store C'$$, 2, 'store C has movements');
select t.ok($$delete from public.stores where store_name = 'Store C'$$, 'deleting a store cascades through products, users and movements');
select t.count_is($$select count(*) from public.stock_movements m where m.product_id not in (select product_id from public.products)$$, 0, 'no orphan movements after cascade');
select t.count_is($$select count(*) from public.products where barcode = 'C-1'$$, 0, 'store C products gone');
select t.count_is($$select count(*) from public.users where user_id = '00000000-0000-0000-0000-0000000000c1'$$, 0, 'store C users gone');
delete from auth.users where id = '00000000-0000-0000-0000-0000000000c1';

-- deleting a user keeps their movements (user_id becomes null)
select t.signup('00000000-0000-0000-0000-0000000000a3', 'a3@test.dev', (select jsonb_build_object('mode','join','full_name','Temp','store_code',store_code) from public.stores where store_name='Store A'));
select t.as_user('00000000-0000-0000-0000-0000000000a3');
select public.record_stock_movement(current_setting('t.pa')::uuid, 'stock_in', 1, 'temp user');
select t.as_db();
select t.count_is($$select count(*) from public.stock_movements where user_id = '00000000-0000-0000-0000-0000000000a3'$$, 1, 'movement attributed to the temp user');
select t.ok($$delete from auth.users where id = '00000000-0000-0000-0000-0000000000a3'$$, 'deleting a user works even though they have movements');
select t.count_is($$select count(*) from public.stock_movements where user_id is null and remarks = 'temp user'$$, 1, 'their movement is kept with user_id = null');

-- ===== sample data =====
select t.as_user(:'a_staff');
select t.fails($$select public.load_sample_data()$$, 'staff cannot load samples', 'SC403');
select t.as_user(:'a_admin');
select t.count_is($$select (public.load_sample_data()->>'added')::int$$, 17, 'load_sample_data adds 17 products');
select t.count_is($$select (public.load_sample_data()->>'added')::int$$, 0, 'load_sample_data is idempotent');
select t.count_is($$select count(*) from public.products where barcode ~ '^2000000001[0-9]{3}$'$$, 12, '12 EAN-13 sample barcodes');
select t.count_is($$select count(*) from public.stock_movements where remarks = 'Opening stock (sample data)'$$, 16, 'opening stock movements (zero-stock item has none)');
select t.as_user(:'b_admin');
select t.count_is($$select count(*) from public.products where sku = 'WM-001'$$, 0, 'sample data did not leak into store B');

-- ===== reports / store code =====
select t.as_user(:'a_admin');
select t.count_is($$select count(*) from public.report_top_movers(30)$$, 1, 'top movers returns sold products');
select t.ok($$select public.regenerate_store_code()$$, 'admin can regenerate the store code');
select t.count_is($$select count(*) from public.check_store_code((select public.get_store_code())) c where c$$, 1, 'regenerated code is valid');

-- ===== end =====
select t.as_db();
drop schema t cascade;
\echo ALL SQL TESTS PASSED
