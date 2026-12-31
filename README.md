# Chiya Godam

Digital menu, QR table ordering, point-of-sale, billing, and customer credit (**udharo**) system for a small tea shop in Nepal.

## Local Development (`shared-demo` sandbox)
```bash
npm install
npm run dev
```
Open `http://localhost:3000`.

- **Customer menu (no table picker)**: `/`
- **Table QR deep link**: Open `/admin/qr-codes` to test or print high-resolution QR cards for Tables 01–07 (or add Table 08+).
- **Staff login**: `/login` (or `/admin/login`, `/waiter/login`). In `shared-demo` mode, choose **Sample Admin** or **Sample Waiter**.

## Verification Commands
```bash
npm run typecheck
npm run lint
npm test
npm run test:db
npm run build
```

## Free Live Hosting: Supabase Free + Cloudflare Pages Free (Rs. 0/month)

No paid servers, credit card, or always-on shop computer required.

### Step 1: Set up Supabase Free (Database + Login + Live Sync)
1. Create a free account at [supabase.com](https://supabase.com) and create a new project (choose **Singapore** or **Mumbai** region for Nepal).
2. Open **SQL Editor** and run these three files **in order**:
   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_rpc_and_policies.sql`
   3. `supabase/seed.sql`
3. Create your real Admin login in **Authentication → Users → Add user → Create new user** (email + strong password, check **Auto Confirm User**). Copy the **User UID**.
4. Run this SQL in **SQL Editor** (replace the UID, username, and name):
   ```sql
   INSERT INTO public.profiles (id, username, display_name, role, is_active)
   VALUES ('PASTE-USER-UID-HERE', 'owner', 'Shop Owner', 'admin', true);
   ```
   *(Repeat with `role = 'waiter'` for each waiter.)*
5. Copy your **Project URL** and **anon public key** from **Settings → API**. Never put the `service_role` key anywhere in frontend env vars or Git.

### Step 2: Export to GitHub Free
Push/export this repository to your free GitHub account.

### Step 3: Deploy on Cloudflare Pages Free
1. Create a free account at [dash.cloudflare.com](https://dash.cloudflare.com).
2. Go to **Workers & Pages → Create → Pages → Connect to Git** and choose your GitHub repo.
3. Build settings:
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Add **Environment variables** (Production):
   - `VITE_DATA_MODE` = `supabase`
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase `anon` public key
   - `VITE_PUBLIC_ORIGIN` = `https://your-project.pages.dev` (your Cloudflare Pages URL)
5. Click **Save and Deploy**. Direct QR links (`/t/...`) and staff routes (`/admin/login`) work automatically via `public/_redirects`.

### Step 4: Set QR URL & Print Table Cards
1. Open `https://your-project.pages.dev/admin/login` and sign in with your Supabase Admin email & password.
2. Go to **Settings**, confirm **Public QR Origin** matches `https://your-project.pages.dev`, and save.
3. Go to **Table QR Codes** and print **A4 Table Cards** (or download PNG/PDF per table).

---

## सरल नेपाली निर्देशिका (Simple Nepali Guide — नि:शुल्क लाइभ होस्टिङ)

1. **Supabase नि:शुल्क खाता बनाउनुहोस्**: [supabase.com](https://supabase.com) मा गएर नयाँ प्रोजेक्ट बनाउनुहोस् (Mumbai वा Singapore छान्नुहोस्)।
2. **SQL फाइलहरू क्रमशः चलाउनुहोस्** (**SQL Editor** मा गएर एक-एक गरी पेस्ट गरी **Run** थिच्नुहोस्):
   - पहिला: `supabase/migrations/0001_initial_schema.sql`
   - दोस्रो: `supabase/migrations/0002_rpc_and_policies.sql`
   - तेस्रो: `supabase/seed.sql`
3. **आफ्नो Admin इमेल र पासवर्ड बनाउनुहोस्**: Supabase को **Authentication → Users → Add user** मा गएर इमेल/पासवर्ड बनाउनुहोस् (**Auto Confirm** टिक लगाउनुहोस्)। त्यसपछि बनेको **User UID** कपी गरेर SQL Editor मा माथिको `INSERT INTO public.profiles ...` चलाउनुहोस्।
4. **GitHub मा कोड राख्नुहोस्**: AI Studio को **GitHub** बटन थिचेर पूरा कोड आफ्नो नि:शुल्क GitHub खातामा राख्नुहोस्।
5. **Cloudflare Pages मा नि:शुल्क लाइभ गर्नुहोस्**: [dash.cloudflare.com](https://dash.cloudflare.com) मा GitHub जोड्नुहोस्, Build command `npm run build`, Output directory `dist` राख्नुहोस्, र यी 4 वटा Environment variables थप्नुहोस्:
   - `VITE_DATA_MODE` = `supabase`
   - `VITE_SUPABASE_URL` = Supabase को Project URL
   - `VITE_SUPABASE_ANON_KEY` = Supabase को anon public key
   - `VITE_PUBLIC_ORIGIN` = तपाईंको Cloudflare Pages को `https://...pages.dev` लिंक
6. **QR कार्ड छाप्नुहोस्**: लाइभ लिंकको `/admin/login` बाट लगइन गर्नुहोस्, **Settings → Public QR Origin** मा लाइभ लिंक सेभ गर्नुहोस् र **Table QR Codes** बाट प्रिन्ट गर्नुहोस्।

**सुरक्षा नोट**: `service_role` key कहिल्यै पनि `VITE_` variable वा GitHub मा नराख्नुहोस्।
