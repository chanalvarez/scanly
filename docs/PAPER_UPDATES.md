# Things in the Activity 3 paper that now differ

Update these so the paper matches the app:

1. **Keys are UUIDs**, not `INT AUTO_INCREMENT` (`store_id`, `user_id`, `category_id`, `product_id`). Only `movement_id` is a sequential integer.
2. **No `password_hash` column** in `users`. Passwords are handled by Supabase Auth (bcrypt, in `auth.users`); `users.user_id` references `auth.users.id`, and `users.email` is just a display copy.
3. **`products.sku` was added** (optional, uppercase, unique per store). The paper's product table has no SKU.
4. **`stock_movements.client_request_id` was added** (nullable uuid, unique per store) so a stock change made offline can be re-sent without being applied twice.
5. **Low stock rule is `quantity_on_hand <= reorder_level`** (at or below), per product. The old global "alert threshold" setting no longer exists.
6. **`cost_price` is admin-only**: staff cannot read it, even through the API. **`quantity_on_hand` cannot be edited directly** by anyone in the app: it only changes through a stock movement, which makes the movement log a complete audit trail.
7. **Cascade rules** exactly as in the paper: store → users/categories/products/movements = CASCADE; category → product = SET NULL; product → movements = RESTRICT (so products are *deactivated*, not deleted); user → movements = SET NULL.
8. **`stock_movements` is immutable**: a trigger blocks every UPDATE and DELETE (only foreign-key cascades pass). Corrections are new `adjustment` rows, and adjustments require remarks and an admin.
9. **Roles are enforced in the database** (Row Level Security + column privileges + admin-only functions), not just hidden in the interface. Staff can scan and do stock in/out; only admins edit products, prices, categories, the team and the store, and adjust stock.
10. **Store codes**: each store has a join code `SCN-XXXX` (no `0/O/1/I`). Registering with it creates a *staff* account; creating a store creates the *admin*. Admins can regenerate the code. The role never comes from what the browser sends.
11. **Two new stored rules** worth mentioning: deactivated users lose all access immediately, and the last active admin of a store cannot be demoted or deactivated.
12. **Offline design**: IndexedDB cache + service worker; stock changes are queued as *deltas* (not absolute counts) and replayed through the same function with an idempotency key.
13. **Labels**: every product has a printable label (barcode-only: name, price, SKU and a large EAN-13/UPC/Code 128 barcode with its number). Internal barcodes are generated in the GS1 internal-use range 200–299.
14. **Legacy data**: the old single `inventory` table is kept as `inventory_legacy` (locked) and imported with `migrate_legacy_inventory()`.
