# PROJECT_STATUS.md — Chiya Godam

## Active Data Mode
- `shared-demo` (Express + WebSocket `/ws` + persistent atomic JSON store at `.data/chiya-godam-store.json`).

## Implemented & Ready
- Full bilingual (`en` / `ne`) customer ordering (`/`, `/t/:tableToken`, `/cart`, `/my-orders`) with zero customer table picker.
- All 6 waiter routes (`/waiter/*`) and all 14 admin routes (`/admin/*`).
- Shared server-authoritative order rounds, waiter calls, deduplication, WebSocket live updates, opt-in sound alerts, manual refresh.
- Integer paisa billing, fixed/% discounts, optional VAT/service (default off), Cash/eSewa/Khalti/Bank QR/Other, explicit digital verification, printable 80mm/58mm/A4 receipts + PDF.
- Customer credit (udharo) with 2/3/7 day shortcuts, immediate table release, overdue detection, single full settlement, and separate revenue reconciliation.
- Dynamic Table 08+ creation, visit transfers/merges, QR generation/PNG/PDF/A4 cards, QR rotation invalidating old sessions.
- Excel (`.xlsx`) & PDF report exports.
- Installable PWA manifest, real PNG icons (`192`, `512`, maskable `512`, `180` apple-touch), NetworkOnly API caching rule.
- Production Supabase PostgreSQL migration (`supabase/migrations/0001_initial_schema.sql`), seed SQL, and architecture ERD.

## Still Requires External Owner Credentials
- Deploying `supabase/migrations/0001_initial_schema.sql` to a live Supabase project and switching `VITE_DATA_MODE=supabase`.
- Cloudflare Pages custom deployment and setting `VITE_PUBLIC_ORIGIN` to the final HTTPS domain before printing physical cards.
