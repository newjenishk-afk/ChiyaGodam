# AGENTS.md — Chiya Godam

## Critical Business Rules
- Currency is NPR, displayed as `Rs.`, stored strictly as integer paisa (`100 paisa = Rs. 1`).
- Percentages are stored in basis points (`1000 bps = 10%`).
- Business dates use `Asia/Kathmandu` (`+05:45`).
- Customers never see or choose a table picker anywhere on `/` or `/cart`.
- QR scanning alone never occupies a table; a dining visit starts on the first valid order.
- Guests only see their own orders and requests (`guestSessionId` + `tableToken` + `visitGeneration`).
- Customer credit (udharo) releases the table immediately with ZERO payment/revenue recorded until collected later.
- Never silently fall back from `supabase` mode to `demo` mode.

## Verification Scripts
- `npm test` — domain money math, Kathmandu dates, cart merging, order transitions.
- `npm run test:db` — store acceptance tests (QR isolation, 4-round Rs. 360 visit, 10% discount, udharo overdue & settlement, Table 08 + QR rotation).
- `npm run typecheck` — strict TypeScript check.
- `npm run build` — production Vite + PWA bundle.
