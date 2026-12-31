-- Chiya Godam Production Schema (Supabase PostgreSQL)
-- Money is stored as integer paisa (100 paisa = Rs. 1).
-- Percentages are stored in basis points (1000 bps = 10%).
-- Business dates use Asia/Kathmandu (+05:45).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Staff Profiles (linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'waiter')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Shop Settings (singleton row id = 1)
CREATE TABLE IF NOT EXISTS public.shop_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  shop_name TEXT NOT NULL DEFAULT 'Chiya Godam',
  shop_name_ne TEXT NOT NULL DEFAULT 'चिया गोदाम',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  opening_hours TEXT NOT NULL DEFAULT '06:30 AM – 08:30 PM',
  currency TEXT NOT NULL DEFAULT 'NPR' CHECK (currency = 'NPR'),
  default_language TEXT NOT NULL DEFAULT 'en' CHECK (default_language IN ('en', 'ne')),
  tax_enabled BOOLEAN NOT NULL DEFAULT false,
  vat_rate_bps INTEGER NOT NULL DEFAULT 1300 CHECK (vat_rate_bps BETWEEN 0 AND 5000),
  service_enabled BOOLEAN NOT NULL DEFAULT false,
  service_rate_bps INTEGER NOT NULL DEFAULT 1000 CHECK (service_rate_bps BETWEEN 0 AND 5000),
  merchant_qr_url TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  receipt_footer TEXT NOT NULL DEFAULT 'Thank you for visiting Chiya Godam.',
  receipt_footer_ne TEXT NOT NULL DEFAULT 'चिया गोदाम आउनुभएकोमा धन्यवाद।',
  public_origin TEXT NOT NULL DEFAULT '',
  shop_open BOOLEAN NOT NULL DEFAULT true,
  online_ordering_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Physical Tables
CREATE TABLE IF NOT EXISTS public.restaurant_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  name_ne TEXT NOT NULL,
  seats INTEGER NOT NULL DEFAULT 4 CHECK (seats BETWEEN 1 AND 20),
  lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'disabled', 'archived')),
  qr_token TEXT UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex'),
  qr_token_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Dining Visits (at most one active/locked visit per physical table!)
CREATE TABLE IF NOT EXISTS public.table_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id),
  visit_number BIGSERIAL,
  generation INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'checkout_locked', 'closed')),
  discount_type TEXT NOT NULL DEFAULT 'none' CHECK (discount_type IN ('none', 'fixed', 'percent')),
  discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at TIMESTAMPTZ,
  locked_by UUID REFERENCES public.profiles(id),
  closed_at TIMESTAMPTZ,
  closed_reason TEXT CHECK (closed_reason IN ('paid', 'credit', 'empty_closed', 'merged')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_visit_per_table
  ON public.table_sessions(table_id)
  WHERE status IN ('open', 'checkout_locked');

-- 5. Individual Guest Sessions (privacy isolated per browser/phone)
CREATE TABLE IF NOT EXISTS public.guest_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id),
  table_token_snapshot TEXT NOT NULL,
  visit_generation INTEGER NOT NULL,
  guest_ref TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '6 hours'),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Catalog: Categories, Products, Options
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  name_ne TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES public.categories(id),
  name TEXT NOT NULL,
  name_ne TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  description_ne TEXT NOT NULL DEFAULT '',
  price_paisa INTEGER NOT NULL CHECK (price_paisa >= 0),
  image_url TEXT,
  is_available BOOLEAN NOT NULL DEFAULT true,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  supports_sugar_options BOOLEAN NOT NULL DEFAULT true,
  supports_tea_options BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Orders & Snapshot Lines
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT UNIQUE NOT NULL,
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id),
  session_id UUID NOT NULL REFERENCES public.table_sessions(id),
  guest_session_id UUID REFERENCES public.guest_sessions(id),
  source TEXT NOT NULL CHECK (source IN ('qr', 'waiter', 'admin_pos')),
  created_by_staff_id UUID REFERENCES public.profiles(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'preparing', 'ready', 'served', 'cancelled')),
  subtotal_paisa INTEGER NOT NULL CHECK (subtotal_paisa >= 0),
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT UNIQUE NOT NULL,
  cancel_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id),
  product_name TEXT NOT NULL,
  product_name_ne TEXT NOT NULL,
  unit_price_paisa INTEGER NOT NULL CHECK (unit_price_paisa >= 0),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  options_total_paisa INTEGER NOT NULL DEFAULT 0,
  line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0),
  notes TEXT NOT NULL DEFAULT '',
  is_cancelled BOOLEAN NOT NULL DEFAULT false,
  cancelled_reason TEXT
);

CREATE TABLE IF NOT EXISTS public.order_item_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  option_id TEXT NOT NULL,
  label TEXT NOT NULL,
  label_ne TEXT NOT NULL,
  price_delta_paisa INTEGER NOT NULL DEFAULT 0
);

-- 8. Waiter Requests
CREATE TABLE IF NOT EXISTS public.waiter_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number TEXT UNIQUE NOT NULL,
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id),
  session_id UUID REFERENCES public.table_sessions(id),
  guest_session_id UUID REFERENCES public.guest_sessions(id),
  reason TEXT NOT NULL CHECK (reason IN ('take_order', 'bring_water', 'need_assistance', 'modify_order', 'request_bill')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'completed')),
  acknowledged_by UUID REFERENCES public.profiles(id),
  acknowledged_at TIMESTAMPTZ,
  completed_by UUID REFERENCES public.profiles(id),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Frozen Bills, Bill Items, Payments & Customer Credit (Udharo)
CREATE TABLE IF NOT EXISTS public.bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_number TEXT UNIQUE NOT NULL,
  session_id UUID UNIQUE NOT NULL REFERENCES public.table_sessions(id),
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id),
  table_name TEXT NOT NULL,
  subtotal_paisa INTEGER NOT NULL CHECK (subtotal_paisa >= 0),
  discount_type TEXT NOT NULL CHECK (discount_type IN ('none', 'fixed', 'percent')),
  discount_value INTEGER NOT NULL DEFAULT 0,
  discount_paisa INTEGER NOT NULL DEFAULT 0,
  service_enabled BOOLEAN NOT NULL DEFAULT false,
  service_rate_bps INTEGER NOT NULL DEFAULT 0,
  service_paisa INTEGER NOT NULL DEFAULT 0,
  tax_enabled BOOLEAN NOT NULL DEFAULT false,
  vat_rate_bps INTEGER NOT NULL DEFAULT 0,
  vat_paisa INTEGER NOT NULL DEFAULT 0,
  grand_total_paisa INTEGER NOT NULL CHECK (grand_total_paisa >= 0),
  status TEXT NOT NULL CHECK (status IN ('draft', 'paid', 'credit')),
  issued_by UUID NOT NULL REFERENCES public.profiles(id),
  business_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kathmandu')::date),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bill_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES public.bills(id) ON DELETE CASCADE,
  product_id UUID NOT NULL,
  product_name TEXT NOT NULL,
  product_name_ne TEXT NOT NULL,
  unit_price_paisa INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  options_label TEXT NOT NULL DEFAULT '',
  line_total_paisa INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS public.customer_credits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_number TEXT UNIQUE NOT NULL,
  bill_id UUID UNIQUE NOT NULL REFERENCES public.bills(id),
  table_id UUID NOT NULL REFERENCES public.restaurant_tables(id),
  table_name TEXT NOT NULL,
  customer_ref TEXT NOT NULL,
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  paid_upfront_paisa INTEGER NOT NULL DEFAULT 0 CHECK (paid_upfront_paisa >= 0),
  status TEXT NOT NULL DEFAULT 'outstanding' CHECK (status IN ('outstanding', 'paid')),
  issue_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kathmandu')::date),
  due_date DATE,
  issued_by UUID NOT NULL REFERENCES public.profiles(id),
  settled_at TIMESTAMPTZ,
  settled_business_date DATE,
  settled_by UUID REFERENCES public.profiles(id),
  settled_method TEXT CHECK (settled_method IN ('cash', 'esewa', 'khalti', 'bank_qr', 'other')),
  settled_receipt_number TEXT,
  idempotency_key TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT UNIQUE NOT NULL,
  bill_id UUID NOT NULL REFERENCES public.bills(id),
  credit_id UUID REFERENCES public.customer_credits(id),
  table_name TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash', 'esewa', 'khalti', 'bank_qr', 'other')),
  amount_due_paisa INTEGER NOT NULL CHECK (amount_due_paisa >= 0),
  amount_received_paisa INTEGER NOT NULL CHECK (amount_received_paisa >= amount_due_paisa),
  change_paisa INTEGER NOT NULL CHECK (change_paisa >= 0),
  digital_verified BOOLEAN NOT NULL DEFAULT false,
  confirmed_by UUID NOT NULL REFERENCES public.profiles(id),
  business_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kathmandu')::date),
  idempotency_key TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Notifications & Immutable Activity Audit Logs
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  title_ne TEXT NOT NULL,
  message TEXT NOT NULL,
  message_ne TEXT NOT NULL,
  table_id UUID REFERENCES public.restaurant_tables(id),
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Row-Level Security (Strict Least Privilege)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.table_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waiter_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_staff() RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active = true);
$$;

CREATE OR REPLACE FUNCTION public.is_admin() RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin' AND is_active = true);
$$;

-- Public menu read only
CREATE POLICY "Public read active categories" ON public.categories FOR SELECT USING (is_active = true AND is_archived = false);
CREATE POLICY "Public read non-archived products" ON public.products FOR SELECT USING (is_archived = false);
CREATE POLICY "Staff read orders" ON public.orders FOR SELECT USING (public.is_staff());
CREATE POLICY "Staff read requests" ON public.waiter_requests FOR SELECT USING (public.is_staff());
CREATE POLICY "Admin only bills" ON public.bills FOR SELECT USING (public.is_admin());
CREATE POLICY "Admin only payments" ON public.payments FOR SELECT USING (public.is_admin());
CREATE POLICY "Admin only credits" ON public.customer_credits FOR SELECT USING (public.is_admin());
CREATE POLICY "Admin only activity logs" ON public.activity_logs FOR SELECT USING (public.is_admin());
