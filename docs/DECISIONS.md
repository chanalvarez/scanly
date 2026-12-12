# Decisions (judgment calls made while building v2)

## Security

* **`cost_price` hidden with column privileges** (the preferred option in the brief). `authenticated` has `SELECT` on every products column *except* `cost_price`; the app lists columns explicitly (`PRODUCT_COLUMNS` in `lib/db.ts`) and admins read costs through the admin-only RPC `get_product_costs()`. Verified: both `select cost_price` and `select *` fail for staff **and** admins at the API level, and a Playwright test checks that no REST response seen by a staff browser contains `cost_price`. A side effect: nobody can `select *` on products, by design.
* **Products are not in the realtime publication.** Realtime sends whole rows and does not honour column privileges, so publishing `products` would leak `cost_price` to staff. Only `stock_movements` (no secrets) is published; the app subscribes with `filter: store_id=eq.<id>` and refetches the product list when a movement arrives. Product *edits* by an admin reach other devices on their next refresh/focus.
* **`store_code` is not selectable by staff** (column privileges on `stores`); admins use `get_store_code()`. A staff member who could read the code could hand it to anyone.
* **Staff can't see inactive products** (select policy: `is_active or admin`). Inactive products are how "delete" works, so hiding them from staff is the closest equivalent.
* **Store code guessing.** The code is `SCN-` + 4 characters from a 32-letter alphabet (about 1 million codes) as the brief specifies, and `check_store_code` is callable by anon. Someone could try codes to join a store as *staff* (staff can't change prices, see costs or manage anything). Mitigations available today: admins can regenerate the code, deactivate any member, and turn on "Confirm email" in Supabase Auth. If this matters for a real deployment, lengthen the code or require admin approval for new members.
* **`security definer` functions all set `search_path = public`**, qualify `auth.uid()`, and have `EXECUTE` revoked from `public`/`anon`/`authenticated` before specific grants. `migrate_legacy_inventory` and the internal helpers (`generate_store_code`, `handle_new_user`, trigger functions) are not granted to anyone.
* **Immutable log + cascades.** The trigger allows deletes and `user_id → null` updates only when `pg_trigger_depth() > 1` (i.e. fired by a foreign-key action). Tested: store deletion cascades, user deletion keeps movements, and even the DB owner can't update/delete a movement directly.
* **`ON DELETE RESTRICT` for movements → products** is kept as specified; the tests confirm store deletion still works.
* **Error codes.** Our RPCs raise `SC401/403/404/409/422` so the app can show the server's message as-is, while real Postgres errors are mapped to friendly text in `friendlyDbError`.
* **No service-role key anywhere.** Only the anon key is used in the browser and in `middleware.ts`.
* **Open-redirect protection** on `?next=` (same-site relative paths only) in middleware, login and the auth callback.
* **CSV export** prefixes cells that start with `= + - @` so spreadsheets don't run them as formulas.

## App behaviour

* **Opening stock** when adding a product is recorded as a `stock_in` movement with remarks "Opening stock" (the insert grant excludes `quantity_on_hand`). If the product saves but the movement fails, the message says so.
* **Stock changes always go through movements**, including the scanner card. Quantity box + "Stock in"/"Stock out" replaces the old ±1 buttons (one tap used to mean one write; now it's an audited, quantified action).
* **Adjust stock UI** asks for the *actual count* and computes the delta, as the brief describes; the RPC receives the signed delta.
* **Offline queue stores deltas** with a `client_request_id`; the displayed number is `cached quantity + pending deltas`, so nothing is double counted. Server rejections are dropped and explained (one toast per dropped change, with the reason). Network errors stay queued, in order.
* **Offline + QR label.** Scanning a label online navigates to `/items/<id>`. Offline, the item's HTML page might not be in the browser cache, so the scanner shows the cached product card (quick stock in/out) instead. The item page itself works offline for pages that were opened before (service worker + IndexedDB) – tested with a reload while offline.
* **Service worker.** `next-pwa`'s default caching stores every cross-origin GET (it would keep authenticated Supabase responses and show them after sign-out). `next.config.js` now defines its own rules: static files, images and page shells only; data is never cached by the service worker. `next-pwa` doesn't auto-register for the App Router, so `ServiceWorkerRegister` does it. Sign-out deletes `scanly-pages` and the whole IndexedDB.
* **Signed in but offline at start-up.** If the session can't be verified because there's no network, the app runs from the cached profile (banner: "Offline"). It never signs out because a token refresh failed due to the network. A different user/store than the cache was built for wipes the cache first.
* **Sign-out with unsynced changes** tries to sync first; if some remain it asks before discarding them.
* **Deactivation** is noticed when the app regains focus/connection (profile re-check every ≥ 30 s on focus) and at the next page load; RLS blocks the data immediately regardless.
* **Scan frame.** The frame is now 300 × 260 (was 288 × 112) so a label's square QR fits; retail barcodes still decode in it. The video element keeps its natural aspect ratio: forcing `height: 100%` + `object-fit: cover` (the old CSS) broke html5-qrcode's scan-region mapping whenever camera and screen shapes differed – found and fixed with the fake-camera test.
* **Labels.** One canvas renderer (`lib/labels.ts`) feeds the preview, the PNG download and printing, so what you see is what prints. 750 × 450 px (5:3). A4 sheet = 3 × 7 labels of 63.5 × 38.1 mm (Avery L7160 sized); single = 50 × 30 mm with `@page size`. Printing works through a portal under `<body>` + `@media print` rules that hide everything else. The QR uses error correction M and a 4-module quiet zone; the linear barcode uses EAN-13/UPC-A/EAN-8 only with valid check digits, otherwise Code 128.
* **Generate barcode** = `2` + 11 random digits + GS1 check digit (prefix 200–299), unique against the barcodes already loaded in the store (the DB unique constraint is the final guard).
* **Admin navigation.** Staff see Inventory / Scan / Settings. Admins get a "Manage" tab (`/more`) listing Reports, Labels, Categories, Movements, Team.
* **Margin %** in reports = (retail − cost) ÷ retail over the active items that have a cost price (items without a cost are counted separately and excluded).
* **Sample data** is defined in `load_sample_data()` (SQL) and mirrored in `lib/sample-data.ts` for reference; the 12 EAN-13 codes were verified to have valid check digits. `supabase/seed.sql` was removed.
* **Realtime** needs no setup in `schema.sql` beyond adding `stock_movements` to `supabase_realtime`, which the script does if the publication exists.

## Tooling

* `supabase/migrate_v1_to_v2.sql` is **generated** from `schema.sql` by `supabase/build-migration.mjs` (prelude + schema + postlude), so the two can't drift.
* SQL tests run on the same Postgres image the Supabase CLI uses (`supabase/tests/run.sh`). Browser tests run against a local stack of the Supabase images (Postgres + GoTrue + PostgREST + a tiny CORS proxy, `e2e/stack.sh`), not the hosted project.
* `tsconfig` target set to ES2017 (Next's default is ES5, which rejects iterating strings in the e2e helpers).
