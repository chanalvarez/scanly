# Scanly

Mobile-first inventory PWA with barcode scanning. Built with Next.js 14, Supabase, Tailwind and `html5-qrcode`.

## Setup

1. Install dependencies: `npm install`
2. Create a Supabase project, then run `supabase/schema.sql` in the SQL editor (safe to re-run).
3. Copy `.env.local.example` to `.env.local` and fill in your Supabase URL and anon key.
4. Optional demo data: run `supabase/seed.sql`, or tap **Load sample items** on the empty dashboard.
5. `npm run dev` and open http://localhost:3000

The camera only works on `localhost` or over HTTPS. To try it on a phone, deploy (e.g. Vercel) or use an HTTPS tunnel.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (PWA/service worker disabled) |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |

## Sample products and barcodes

`seed.sql` adds 17 products. Five use text barcodes (`PROD-WM-001` …); twelve use valid EAN-13 codes in the
GS1 internal-use range (e.g. `2000000001012` = HDMI Cable 2m). Show any of these codes on a screen or print them
to test the scanner.

## Guardrails

- Forms validate name, SKU, barcode, stock (whole number, 0–1,000,000) and price (0–10,000,000, 2 decimals), and catch duplicate SKUs/barcodes before saving.
- The database enforces the same limits with `check` constraints.
- Offline edits are queued and uploaded automatically from any page when the connection returns; changes the server rejects are dropped with a message instead of retrying forever.
- The scanner falls back to an offline copy of the inventory when there is no connection.

## Troubleshooting

- **"Connect Supabase" screen**: `.env.local` is missing or the dev server wasn't restarted after creating it.
- **"inventory table doesn't exist"**: run `supabase/schema.sql`.
- **Camera error**: allow camera permission for the site and use HTTPS/localhost.
- **Build fails fetching the Inter font**: the build needs internet access to Google Fonts.
