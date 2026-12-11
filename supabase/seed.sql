-- Scanly sample products
-- Run in the Supabase SQL editor AFTER schema.sql. Safe to run more than once:
-- rows whose SKU or barcode already exist are skipped.
--
-- The first five use text barcodes (Code 128 / QR). The rest are valid EAN-13 codes from the
-- GS1 "internal use" range (200-299), so they never clash with real products and scan on any
-- retail barcode scanner (try showing them on a screen or printing them).
-- Keep in sync with lib/sample-data.ts.

insert into inventory (name, sku, qr_code, stock_count, price) values
  ('Wireless Mouse', 'WM-001', 'PROD-WM-001', 15, 449.00),
  ('Mechanical Keyboard', 'KB-001', 'PROD-KB-001', 3, 2499.00),
  ('USB-C Hub', 'HB-001', 'PROD-HB-001', 8, 1299.00),
  ('Monitor Stand', 'MS-001', 'PROD-MS-001', 1, 899.00),
  ('Webcam HD', 'WC-001', 'PROD-WC-001', 22, 1599.00),
  ('Laptop Sleeve 14-inch', 'LS-001', '2000000001005', 22, 599.00),
  ('HDMI Cable 2m', 'HC-001', '2000000001012', 40, 249.00),
  ('Power Bank 10000mAh', 'PB-001', '2000000001029', 4, 1199.00),
  ('Wireless Earbuds', 'EB-001', '2000000001036', 12, 1899.00),
  ('USB Flash Drive 64GB', 'FD-001', '2000000001043', 0, 349.00),
  ('Laptop Stand', 'LT-001', '2000000001050', 7, 749.00),
  ('Gaming Mouse Pad', 'MP-001', '2000000001067', 30, 399.00),
  ('Ethernet Cable 5m', 'EC-001', '2000000001074', 2, 199.00),
  ('Phone Charger 20W', 'PC-001', '2000000001081', 18, 549.00),
  ('Portable SSD 500GB', 'SD-001', '2000000001098', 6, 3499.00),
  ('Webcam Cover', 'WV-001', '2000000001104', 55, 79.00),
  ('Bluetooth Keyboard', 'BK-001', '2000000001111', 9, 1299.00)
on conflict do nothing;
