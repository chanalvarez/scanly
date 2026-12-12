# Scanly

Mobile-first, multi-store inventory PWA with barcode scanning, roles, an audit log and printable labels.
Built with Next.js 14 (App Router), Supabase (Auth + Postgres), Tailwind and `html5-qrcode`.

* **Stores and roles.** Create a store (you become its **admin**) or join one with its store code (you become **staff**).
* **Audited stock.** Every change is an immutable movement (stock in / out / adjustment). Stock can't go below zero.
* **Labels.** Every item has a printable barcode-only label (name, price, SKU and a large barcode with its number). Scanning that barcode opens the item.
* **Works offline.** The store's items are cached on the device; stock changes made offline are queued and synced later.

## Setup

1. `npm install`
2. Create a Supabase project and run the SQL in **Supabase → SQL editor**:
   * new project: `supabase/schema.sql`
   * existing Scanly v1 project (single `inventory` table): `supabase/migrate_v1_to_v2.sql` (keeps your old data, see [Migrating](#migrating-from-v1))

   Both files are safe to run more than once.
3. Supabase → **Authentication → Providers**: Email enabled. "Confirm email" off is simplest for demos; if it's on, users must click the link in their inbox before signing in. Set **Site URL** and **Redirect URLs** to your deployed URL (and `http://localhost:3000` for local work).
4. Copy `.env.local.example` to `.env.local` and fill it in:

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL (Settings → API) |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The `anon` public key. Never put the service-role key in this app. |

5. `npm run dev` and open http://localhost:3000, then **Register → Create a store**.

The camera only works on `localhost` or over HTTPS. Set the same two variables in Vercel → Settings → Environment Variables and redeploy.

## Roles

| | Admin | Staff |
| --- | :---: | :---: |
| View items, search, scan, see an item's history | ✓ | ✓ |
| Stock in / stock out | ✓ | ✓ |
| Adjust stock (count correction, needs a reason) | ✓ | |
| Add/edit/deactivate items, prices, barcodes | ✓ | |
| See cost price, margin, reports | ✓ | |
| Categories, labels, movements log + CSV, team, store settings | ✓ | |

Hiding buttons is only cosmetic. The rules are enforced by the database (row level security, column privileges and admin-only functions), so a staff account can't do admin things even by calling the API directly.

**Team page (admin):** shows the **store code** (`SCN-XXXX`). Share it so staff can choose *Join a store* when registering. You can copy, regenerate it, change roles and deactivate members (they're signed out and locked out immediately).

## Labels and barcode scanning

Labels are **barcode-only**: there is no QR code.

* Open an item: the barcode is shown near the top of the page (staff and admin), and the **Label** card has **Print** (50 × 30 mm) and **Download PNG**.
* **Manage → Labels** prints many at once (all items, one category, or hand-picked) on an A4 sheet (3 × 7) or as single small labels.
* A label shows the item name, price, SKU, then a large centred barcode with its number underneath. The barcode is the item's own barcode value: EAN-13 / UPC-A / EAN-8 when the check digit is valid, otherwise Code 128. The PNG is 1200 × 720 px (about 600 dpi at 50 × 30 mm) with whole-pixel bar widths, so bars stay sharp.
* An item with no barcode value shows a message and (for admins) a **Generate barcode** button instead of an empty label.
* **Scanning** an item's barcode with Scanly's scanner finds it in the signed-in user's store and opens its page directly, for admin and staff. On that page admins can edit the product and everyone can adjust stock. If nothing matches, admins are offered **Add product with this barcode** and staff see "Item not found".
* In the add/edit form, tap **Generate** for a unique internal EAN-13 (GS1 internal-use prefix 200-299). A live barcode preview sits under the field and warns about values that can't be printed or have a bad EAN/UPC check digit.

## Migrating from v1

1. Run `supabase/migrate_v1_to_v2.sql`. It renames your old `inventory` table to `inventory_legacy` (never dropped) and **locks it** (row level security on, no access for the public key).
2. In the app, register your admin with **Create a store**. The Team page shows your store code.
3. In the SQL editor run `select migrate_legacy_inventory('SCN-XXXX');` with your code. Old rows become products with opening stock movements. Re-running skips rows that already exist.

## Offline behaviour

* The items you've loaded are cached in the browser (IndexedDB). Scanning and item pages work without a connection.
* Stock in/out/adjust made offline are queued as **changes** (not absolute counts), so two people selling offline don't overwrite each other. They sync automatically when the connection returns (from any page); a retry can never be applied twice. If the server rejects one (not enough stock, item deactivated…), it is dropped and you're told why.
* Adding/editing items, categories, team and store settings need a connection.
* Signing out clears everything stored on the device.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (service worker disabled) |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` / `npm run lint` | TypeScript / ESLint |
| `npm run test:sql` | Database tests on a real Postgres in Docker (`supabase/tests`) |
| `npm run e2e:stack` | Starts a local Supabase-like stack in Docker for browser tests (`npm run e2e:stack:down` stops it) |
| `npm run test:e2e` | Playwright browser tests (needs the stack; builds and serves the app on :3100). First time: `npx playwright install chromium` |

## Sample data

Admins can tap **Load sample items** (Settings, or the empty inventory) to add 17 demo products and categories. Five use text barcodes (`PROD-WM-001` …); twelve use valid EAN-13 codes (e.g. `2000000001012` = HDMI Cable 2m), handy for testing the scanner.

## More documentation

* `docs/SCHEMA_MAPPING.md`: the paper's tables and columns versus Supabase, with the differences
* `docs/ERD.mmd`: entity relationship diagram (Mermaid)
* `docs/DECISIONS.md`: judgment calls and security choices
* `docs/PAPER_UPDATES.md`: what in the project paper now differs

## Troubleshooting

* **"Connect Supabase" screen**: `.env.local` is missing or the dev server wasn't restarted after creating it.
* **"The database isn't set up for this version yet"**: run `supabase/schema.sql` (new) or `supabase/migrate_v1_to_v2.sql` (existing) in the SQL editor.
* **Sign-up says "Couldn't create the account"**: check the store code / store name; make sure the SQL was run (the sign-up trigger lives in it).
* **Can't sign in after registering**: "Confirm email" is on in Supabase; open the link in your inbox, or turn it off for demos.
* **Camera error**: allow camera permission for the site and use HTTPS/localhost.
* **Build fails fetching the Inter font**: the build needs internet access to Google Fonts.
