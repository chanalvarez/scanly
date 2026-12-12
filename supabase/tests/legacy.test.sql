-- Run AFTER migrate_v1_to_v2.sql on a database that had the v1 `inventory` table (see run.sh).
\set ON_ERROR_STOP on
create schema if not exists t;
grant usage on schema t to public;
create or replace function t.fails(p_sql text, p_label text, p_state text default null) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if p_state is not null and sqlstate <> p_state then raise exception 'FAIL  %: expected % got % (%)', p_label, p_state, sqlstate, sqlerrm; end if;
    raise notice 'PASS  %', p_label; return;
  end;
  raise exception 'FAIL  %: succeeded', p_label;
end $$;
create or replace function t.eq(p_sql text, p_expected bigint, p_label text) returns void language plpgsql as $$
declare v bigint; begin execute p_sql into v;
  if v is distinct from p_expected then raise exception 'FAIL  %: expected % got %', p_label, p_expected, v; end if;
  raise notice 'PASS  %', p_label; end $$;

reset role;
select t.eq($$select count(*) from public.inventory_legacy$$, 3, 'legacy rows were kept');
select t.eq($$select count(*) from pg_class where relname = 'inventory' and relnamespace = 'public'::regnamespace$$, 0, 'old inventory table was renamed');
select t.eq($$select count(*) from pg_class where relname = 'inventory_legacy' and relrowsecurity$$, 1, 'inventory_legacy has RLS enabled');
select t.eq($$select count(*) from pg_policies where tablename = 'inventory_legacy'$$, 0, 'inventory_legacy has no policies');
set role anon;
select t.fails($$select * from public.inventory_legacy$$, 'anon cannot read inventory_legacy', '42501');
select t.fails($$insert into public.inventory_legacy (name, sku, qr_code) values ('x','x','x')$$, 'anon cannot insert into inventory_legacy', '42501');
select t.fails($$update public.inventory_legacy set name = 'x'$$, 'anon cannot update inventory_legacy', '42501');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
set role authenticated;
select t.fails($$select * from public.inventory_legacy$$, 'authenticated cannot read inventory_legacy', '42501');
reset role;

-- register an admin and import
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values ('00000000-0000-0000-0000-0000000000f1', 'f1@test.dev', '{"mode":"create_store","full_name":"Fay","store_name":"Legacy Store"}', 'authenticated', 'authenticated');
select code from (select store_code as code from public.stores where store_name = 'Legacy Store') s \gset
select public.migrate_legacy_inventory(:'code');
select t.eq($$select count(*) from public.products where store_id = (select store_id from public.stores where store_name='Legacy Store')$$, 3, 'all 3 legacy items imported');
select t.eq($$select quantity_on_hand from public.products where barcode = 'LEG-1'$$, 12, 'stock copied');
select t.eq($$select count(*) from public.products where sku = 'LEG-SKU-1' and unit_price = 99.50$$, 1, 'sku uppercased and price copied');
select t.eq($$select count(*) from public.stock_movements where remarks like 'Opening stock (migrated%' and user_id is null$$, 2, 'opening movements created (zero-stock item has none)');
select public.migrate_legacy_inventory(:'code')->>'added' as second_run_added \gset
select t.eq($$select 1$$, case when :'second_run_added' = '0' then 1 else 0 end, 'second import adds nothing (idempotent)');
select t.eq($$select count(*) from public.products where store_id = (select store_id from public.stores where store_name='Legacy Store')$$, 3, 'still 3 products after re-run');

-- A legacy table WITHOUT created_at (only updated_at) must import too
alter table public.inventory_legacy drop column created_at;
insert into public.inventory_legacy (name, sku, qr_code, stock_count, price) values ('No Created At', 'nca-1', 'NCA-1', 4, 12.00);
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values ('00000000-0000-0000-0000-0000000000f2', 'f2@test.dev', '{"mode":"create_store","full_name":"Gus","store_name":"No Created At Store"}', 'authenticated', 'authenticated');
select store_code as code2 from public.stores where store_name = 'No Created At Store' \gset
select public.migrate_legacy_inventory(:'code2');
select t.eq($$select count(*) from public.products where store_id = (select store_id from public.stores where store_name='No Created At Store')$$, 4, 'legacy table without created_at imports (ordered by updated_at, id)');
select t.eq($$select quantity_on_hand from public.products where barcode = 'NCA-1'$$, 4, 'row from created_at-less table copied');
drop schema t cascade;
\echo LEGACY TESTS PASSED
