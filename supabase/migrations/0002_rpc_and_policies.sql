-- Chiya Godam Production RPCs, Counters & Row-Level Security
-- Run AFTER 0001_initial_schema.sql in the Supabase SQL Editor.
-- Zero service-role key required in browser code. All privileged actions run inside SECURITY DEFINER functions.

-- 1. Schema compatibility additions (idempotent)
ALTER TABLE public.shop_settings
  ADD COLUMN IF NOT EXISTS tagline TEXT NOT NULL DEFAULT 'Slow-brewed Himalayan tea, warm snacks, and honest hospitality.',
  ADD COLUMN IF NOT EXISTS tagline_ne TEXT NOT NULL DEFAULT 'हिमाली चिया, ताजा खाजा र न्यानो आतिथ्य।',
  ADD COLUMN IF NOT EXISTS address_ne TEXT NOT NULL DEFAULT 'पाटन दरबार रोड, ललितपुर, नेपाल',
  ADD COLUMN IF NOT EXISTS sound_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS visual_key TEXT NOT NULL DEFAULT 'milk_tea';

ALTER TABLE public.customer_credits
  ADD COLUMN IF NOT EXISTS upfront_payment_id UUID,
  ADD COLUMN IF NOT EXISTS settled_payment_id UUID;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS table_name TEXT,
  ADD COLUMN IF NOT EXISTS ref_id TEXT;

ALTER TABLE public.table_sessions
  ADD COLUMN IF NOT EXISTS locked_by_name TEXT;

-- Ensure sequential business counters
CREATE TABLE IF NOT EXISTS public.app_counters (
  name TEXT PRIMARY KEY,
  val BIGINT NOT NULL DEFAULT 0
);
ALTER TABLE public.app_counters ENABLE ROW LEVEL SECURITY;

INSERT INTO public.app_counters (name, val) VALUES
  ('order', 0),
  ('request', 0),
  ('bill', 0),
  ('receipt', 0),
  ('credit', 0),
  ('visit', 0),
  ('guest_ref', 100)
ON CONFLICT (name) DO NOTHING;

-- 2. Helpers
CREATE OR REPLACE FUNCTION public.ktm_today()
RETURNS DATE
LANGUAGE sql
STABLE
AS $$
  SELECT (now() AT TIME ZONE 'Asia/Kathmandu')::date;
$$;

CREATE OR REPLACE FUNCTION public.next_counter(p_name TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_val BIGINT;
BEGIN
  INSERT INTO public.app_counters(name, val) VALUES (p_name, 1)
  ON CONFLICT (name) DO UPDATE SET val = public.app_counters.val + 1
  RETURNING val INTO v_val;
  RETURN v_val;
END;
$$;

CREATE OR REPLACE FUNCTION public.ne_digits(p_txt TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT translate(p_txt, '0123456789', '०१२३४५६७८९');
$$;

CREATE OR REPLACE FUNCTION public.resolve_option_meta(p_opt_id TEXT)
RETURNS TABLE(group_id TEXT, label TEXT, label_ne TEXT, price_delta_paisa INT)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT opts.group_id, opts.label, opts.label_ne, opts.price_delta_paisa
  FROM (VALUES
    ('sugar_normal', 'sugar', 'Normal sugar', 'सामान्य चिनी', 0),
    ('sugar_none', 'sugar', 'No sugar', 'चिनी बिना', 0),
    ('sugar_less', 'sugar', 'Less sugar', 'कम चिनी', 0),
    ('sugar_extra', 'sugar', 'Extra sugar', 'धेरै चिनी', 0),
    ('mod_extra_ginger', 'tea_mod', 'Extra ginger', 'थप अदुवा', 0),
    ('mod_strong', 'tea_mod', 'Strong tea', 'कडा चिया', 0),
    ('mod_less_milk', 'tea_mod', 'Less milk', 'कम दूध', 0)
  ) AS opts(id, group_id, label, label_ne, price_delta_paisa)
  WHERE opts.id = p_opt_id;
$$;

CREATE OR REPLACE FUNCTION public.recalc_order_subtotal(p_order_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sub INT;
BEGIN
  SELECT COALESCE(SUM(line_total_paisa), 0)::int
  INTO v_sub
  FROM public.order_items
  WHERE order_id = p_order_id AND is_cancelled = false;

  UPDATE public.orders
  SET subtotal_paisa = v_sub, updated_at = now()
  WHERE id = p_order_id;
  RETURN v_sub;
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_bill_totals(
  p_subtotal INT,
  p_discount_type TEXT,
  p_discount_value INT,
  p_service_enabled BOOLEAN,
  p_service_rate_bps INT,
  p_tax_enabled BOOLEAN,
  p_vat_rate_bps INT
)
RETURNS TABLE(discount_paisa INT, service_paisa INT, vat_paisa INT, grand_total_paisa INT)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_disc INT := 0;
  v_after INT;
  v_svc INT := 0;
  v_vat INT := 0;
BEGIN
  IF p_discount_type = 'percent' THEN
    v_disc := ROUND(p_subtotal * LEAST(GREATEST(p_discount_value, 0), 10000)::numeric / 10000)::int;
  ELSIF p_discount_type = 'fixed' THEN
    v_disc := LEAST(GREATEST(p_discount_value, 0), p_subtotal);
  END IF;

  v_after := GREATEST(0, p_subtotal - v_disc);
  IF p_service_enabled THEN
    v_svc := ROUND(v_after * p_service_rate_bps::numeric / 10000)::int;
  END IF;
  IF p_tax_enabled THEN
    v_vat := ROUND((v_after + v_svc) * p_vat_rate_bps::numeric / 10000)::int;
  END IF;
  RETURN QUERY SELECT v_disc, v_svc, v_vat, (v_after + v_svc + v_vat);
END;
$$;

-- 3. Additional RLS Policies (drop-if-exists for idempotency)
ALTER TABLE public.order_item_options ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read shop settings" ON public.shop_settings;
CREATE POLICY "Public read shop settings" ON public.shop_settings FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admin update shop settings" ON public.shop_settings;
CREATE POLICY "Admin update shop settings" ON public.shop_settings FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Staff read profiles" ON public.profiles;
CREATE POLICY "Staff read profiles" ON public.profiles FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "Admin manage profiles" ON public.profiles;
CREATE POLICY "Admin manage profiles" ON public.profiles FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Staff read tables" ON public.restaurant_tables;
CREATE POLICY "Staff read tables" ON public.restaurant_tables FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "Staff read sessions" ON public.table_sessions;
CREATE POLICY "Staff read sessions" ON public.table_sessions FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "Staff read order items" ON public.order_items;
CREATE POLICY "Staff read order items" ON public.order_items FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "Staff read order item options" ON public.order_item_options;
CREATE POLICY "Staff read order item options" ON public.order_item_options FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "Staff read notifications" ON public.notifications;
CREATE POLICY "Staff read notifications" ON public.notifications FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "Admin manage categories" ON public.categories;
CREATE POLICY "Admin manage categories" ON public.categories FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admin manage products" ON public.products;
CREATE POLICY "Admin manage products" ON public.products FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admin read bill items" ON public.bill_items;
CREATE POLICY "Admin read bill items" ON public.bill_items FOR SELECT USING (public.is_admin());

-- 4. JSON serializers matching frontend TypeScript types
CREATE OR REPLACE FUNCTION public.json_shop()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'shopName', s.shop_name,
    'shopNameNe', s.shop_name_ne,
    'tagline', s.tagline,
    'taglineNe', s.tagline_ne,
    'address', s.address,
    'addressNe', s.address_ne,
    'phone', s.phone,
    'openingHours', s.opening_hours,
    'currency', s.currency,
    'defaultLanguage', s.default_language,
    'taxEnabled', s.tax_enabled,
    'vatRateBps', s.vat_rate_bps,
    'serviceEnabled', s.service_enabled,
    'serviceRateBps', s.service_rate_bps,
    'merchantQrUrl', s.merchant_qr_url,
    'logoUrl', s.logo_url,
    'receiptFooter', s.receipt_footer,
    'receiptFooterNe', s.receipt_footer_ne,
    'soundEnabled', s.sound_enabled,
    'publicOrigin', s.public_origin,
    'shopOpen', s.shop_open,
    'onlineOrderingEnabled', s.online_ordering_enabled,
    'demoClockOffsetDays', 0,
    'updatedAt', s.updated_at
  )
  FROM public.shop_settings s WHERE s.id = 1;
$$;

CREATE OR REPLACE FUNCTION public.json_categories(p_only_active BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'nameNe', c.name_ne,
      'sortOrder', c.sort_order,
      'isActive', c.is_active,
      'isArchived', c.is_archived,
      'createdAt', c.created_at,
      'updatedAt', c.updated_at
    ) ORDER BY c.sort_order, c.name
  ), '[]'::jsonb)
  FROM public.categories c
  WHERE (NOT p_only_active) OR (c.is_active = true AND c.is_archived = false);
$$;

CREATE OR REPLACE FUNCTION public.json_products(p_only_visible BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'categoryId', p.category_id,
      'name', p.name,
      'nameNe', p.name_ne,
      'description', p.description,
      'descriptionNe', p.description_ne,
      'pricePaisa', p.price_paisa,
      'imageUrl', p.image_url,
      'visualKey', p.visual_key,
      'isAvailable', p.is_available,
      'isFeatured', p.is_featured,
      'isArchived', p.is_archived,
      'sortOrder', p.sort_order,
      'supportsTeaOptions', p.supports_tea_options,
      'supportsSugarOptions', p.supports_sugar_options,
      'createdAt', p.created_at,
      'updatedAt', p.updated_at
    ) ORDER BY p.sort_order, p.name
  ), '[]'::jsonb)
  FROM public.products p
  WHERE (NOT p_only_visible) OR (p.is_archived = false);
$$;

CREATE OR REPLACE FUNCTION public.json_order_by_id(p_order_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', o.id,
    'orderNumber', o.order_number,
    'tableId', o.table_id,
    'tableName', t.name,
    'sessionId', o.session_id,
    'guestSessionId', o.guest_session_id,
    'source', o.source,
    'createdByStaffId', o.created_by_staff_id,
    'createdByStaffName', pr.display_name,
    'status', o.status,
    'items', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', oi.id,
          'productId', oi.product_id,
          'productName', oi.product_name,
          'productNameNe', oi.product_name_ne,
          'unitPricePaisa', oi.unit_price_paisa,
          'quantity', oi.quantity,
          'options', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'groupId', op.group_id,
              'optionId', op.option_id,
              'label', op.label,
              'labelNe', op.label_ne,
              'priceDeltaPaisa', op.price_delta_paisa
            ))
            FROM public.order_item_options op WHERE op.order_item_id = oi.id
          ), '[]'::jsonb),
          'optionsTotalPaisa', oi.options_total_paisa,
          'lineTotalPaisa', oi.line_total_paisa,
          'notes', oi.notes,
          'isCancelled', oi.is_cancelled,
          'cancelledReason', oi.cancelled_reason
        )
      )
      FROM public.order_items oi WHERE oi.order_id = o.id
    ), '[]'::jsonb),
    'subtotalPaisa', o.subtotal_paisa,
    'notes', o.notes,
    'idempotencyKey', o.idempotency_key,
    'cancelReason', o.cancel_reason,
    'createdAt', o.created_at,
    'updatedAt', o.updated_at
  )
  FROM public.orders o
  JOIN public.restaurant_tables t ON t.id = o.table_id
  LEFT JOIN public.profiles pr ON pr.id = o.created_by_staff_id
  WHERE o.id = p_order_id;
$$;

CREATE OR REPLACE FUNCTION public.json_bill_by_id(p_bill_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', b.id,
    'billNumber', b.bill_number,
    'sessionId', b.session_id,
    'tableId', b.table_id,
    'tableName', b.table_name,
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', bi.id,
        'productId', bi.product_id,
        'productName', bi.product_name,
        'productNameNe', bi.product_name_ne,
        'unitPricePaisa', bi.unit_price_paisa,
        'quantity', bi.quantity,
        'optionsLabel', bi.options_label,
        'lineTotalPaisa', bi.line_total_paisa
      ))
      FROM public.bill_items bi WHERE bi.bill_id = b.id
    ), '[]'::jsonb),
    'subtotalPaisa', b.subtotal_paisa,
    'discountType', b.discount_type,
    'discountValue', b.discount_value,
    'discountPaisa', b.discount_paisa,
    'serviceEnabled', b.service_enabled,
    'serviceRateBps', b.service_rate_bps,
    'servicePaisa', b.service_paisa,
    'taxEnabled', b.tax_enabled,
    'vatRateBps', b.vat_rate_bps,
    'vatPaisa', b.vat_paisa,
    'grandTotalPaisa', b.grand_total_paisa,
    'status', b.status,
    'issuedById', b.issued_by,
    'issuedByName', COALESCE(pr.display_name, 'Admin'),
    'businessDate', b.business_date::text,
    'createdAt', b.created_at,
    'updatedAt', b.created_at
  )
  FROM public.bills b
  LEFT JOIN public.profiles pr ON pr.id = b.issued_by
  WHERE b.id = p_bill_id;
$$;

CREATE OR REPLACE FUNCTION public.json_credit_by_id(p_credit_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', c.id,
    'creditNumber', c.credit_number,
    'billId', c.bill_id,
    'billNumber', b.bill_number,
    'tableId', c.table_id,
    'tableName', c.table_name,
    'customerRef', c.customer_ref,
    'amountPaisa', c.amount_paisa,
    'paidUpfrontPaisa', c.paid_upfront_paisa,
    'upfrontPaymentId', c.upfront_payment_id,
    'status', c.status,
    'issueDate', c.issue_date::text,
    'dueDate', c.due_date::text,
    'issuedById', c.issued_by,
    'issuedByName', COALESCE(pi.display_name, 'Admin'),
    'billSnapshot', public.json_bill_by_id(c.bill_id),
    'settledAt', c.settled_at,
    'settledBusinessDate', c.settled_business_date::text,
    'settledById', c.settled_by,
    'settledByName', ps.display_name,
    'settledMethod', c.settled_method,
    'settledPaymentId', c.settled_payment_id,
    'settledReceiptNumber', c.settled_receipt_number,
    'createdAt', c.created_at,
    'updatedAt', c.updated_at
  )
  FROM public.customer_credits c
  JOIN public.bills b ON b.id = c.bill_id
  LEFT JOIN public.profiles pi ON pi.id = c.issued_by
  LEFT JOIN public.profiles ps ON ps.id = c.settled_by
  WHERE c.id = p_credit_id;
$$;

CREATE OR REPLACE FUNCTION public.json_payment_by_id(p_payment_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', p.id,
    'receiptNumber', p.receipt_number,
    'billId', p.bill_id,
    'billNumber', b.bill_number,
    'sessionId', b.session_id,
    'creditId', p.credit_id,
    'tableName', p.table_name,
    'method', p.method,
    'amountDuePaisa', p.amount_due_paisa,
    'amountReceivedPaisa', p.amount_received_paisa,
    'changePaisa', p.change_paisa,
    'isSimulated', false,
    'digitalVerified', p.digital_verified,
    'confirmedById', p.confirmed_by,
    'confirmedByName', COALESCE(pr.display_name, 'Admin'),
    'businessDate', p.business_date::text,
    'createdAt', p.created_at
  )
  FROM public.payments p
  JOIN public.bills b ON b.id = p.bill_id
  LEFT JOIN public.profiles pr ON pr.id = p.confirmed_by
  WHERE p.id = p_payment_id;
$$;

-- 5. Public & Guest RPCs (anon + authenticated)
CREATE OR REPLACE FUNCTION public.rpc_get_public_menu()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'mode', 'supabase',
    'shop', public.json_shop(),
    'categories', public.json_categories(true),
    'products', public.json_products(true),
    'table', NULL,
    'guestSession', NULL,
    'myOrders', '[]'::jsonb,
    'myRequests', '[]'::jsonb,
    'syncedAt', now()
  );
$$;

CREATE OR REPLACE FUNCTION public.rpc_build_guest_snapshot(
  p_guest_session_id UUID,
  p_table_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_gs public.guest_sessions%ROWTYPE;
  v_tbl public.restaurant_tables%ROWTYPE;
  v_sess public.table_sessions%ROWTYPE;
  v_visit_status TEXT := 'available';
BEGIN
  SELECT * INTO v_gs FROM public.guest_sessions WHERE id = p_guest_session_id;
  IF NOT FOUND OR v_gs.revoked_at IS NOT NULL OR v_gs.expires_at <= now() OR v_gs.table_token_snapshot <> p_table_token THEN
    RAISE EXCEPTION 'Guest session expired or invalid. Please rescan the table QR code.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_tbl FROM public.restaurant_tables WHERE id = v_gs.table_id AND lifecycle_status = 'active';
  IF NOT FOUND OR v_tbl.qr_token <> p_table_token THEN
    RAISE EXCEPTION 'This QR code is no longer active. Please ask staff for the updated card.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_sess FROM public.table_sessions WHERE table_id = v_tbl.id AND status IN ('open', 'checkout_locked') LIMIT 1;
  IF FOUND THEN
    v_visit_status := CASE WHEN v_sess.status = 'checkout_locked' THEN 'billing' ELSE 'occupied' END;
  END IF;

  RETURN jsonb_build_object(
    'mode', 'supabase',
    'shop', public.json_shop(),
    'categories', public.json_categories(true),
    'products', public.json_products(true),
    'table', jsonb_build_object(
      'id', v_tbl.id,
      'code', v_tbl.code,
      'name', v_tbl.name,
      'nameNe', v_tbl.name_ne,
      'seats', v_tbl.seats,
      'visitStatus', v_visit_status
    ),
    'guestSession', jsonb_build_object(
      'id', v_gs.id,
      'tableId', v_gs.table_id,
      'tableTokenSnapshot', v_gs.table_token_snapshot,
      'visitGeneration', v_gs.visit_generation,
      'guestRef', v_gs.guest_ref,
      'createdAt', v_gs.created_at,
      'expiresAt', v_gs.expires_at,
      'revokedAt', v_gs.revoked_at
    ),
    'myOrders', COALESCE((
      SELECT jsonb_agg(public.json_order_by_id(o.id) ORDER BY o.created_at DESC)
      FROM public.orders o
      WHERE o.guest_session_id = v_gs.id
    ), '[]'::jsonb),
    'myRequests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id,
        'requestNumber', r.request_number,
        'tableId', r.table_id,
        'tableName', v_tbl.name,
        'sessionId', r.session_id,
        'guestSessionId', r.guest_session_id,
        'reason', r.reason,
        'status', r.status,
        'acknowledgedById', r.acknowledged_by,
        'acknowledgedByName', NULL,
        'acknowledgedAt', r.acknowledged_at,
        'completedById', r.completed_by,
        'completedByName', NULL,
        'completedAt', r.completed_at,
        'createdAt', r.created_at,
        'updatedAt', r.updated_at
      ) ORDER BY r.created_at DESC)
      FROM public.waiter_requests r
      WHERE r.guest_session_id = v_gs.id
    ), '[]'::jsonb),
    'syncedAt', now()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_open_guest_table(
  p_table_token TEXT,
  p_guest_session_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tbl public.restaurant_tables%ROWTYPE;
  v_gs public.guest_sessions%ROWTYPE;
  v_gen INT := 1;
  v_ref TEXT;
BEGIN
  SELECT * INTO v_tbl FROM public.restaurant_tables WHERE qr_token = p_table_token AND lifecycle_status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or expired table QR code.' USING ERRCODE = '22023';
  END IF;

  IF p_guest_session_id IS NOT NULL THEN
    SELECT * INTO v_gs FROM public.guest_sessions
    WHERE id = p_guest_session_id
      AND table_id = v_tbl.id
      AND table_token_snapshot = p_table_token
      AND revoked_at IS NULL
      AND expires_at > now();
    IF FOUND THEN
      RETURN public.rpc_build_guest_snapshot(v_gs.id, p_table_token);
    END IF;
  END IF;

  SELECT COALESCE(MAX(generation), 0) + 1 INTO v_gen
  FROM public.table_sessions WHERE table_id = v_tbl.id;

  v_ref := 'Guest ' || LPAD(public.next_counter('guest_ref')::text, 3, '0');

  -- Scanning alone NEVER occupies a table (no table_sessions row created here!)
  INSERT INTO public.guest_sessions(table_id, table_token_snapshot, visit_generation, guest_ref)
  VALUES (v_tbl.id, p_table_token, v_gen, v_ref)
  RETURNING * INTO v_gs;

  RETURN public.rpc_build_guest_snapshot(v_gs.id, p_table_token);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_get_guest_snapshot(
  p_guest_session_id UUID,
  p_table_token TEXT
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT public.rpc_build_guest_snapshot(p_guest_session_id, p_table_token);
$$;

-- Shared internal helper for placing order (guest or staff)
CREATE OR REPLACE FUNCTION public.internal_place_order(
  p_table_id UUID,
  p_source TEXT,
  p_guest_session_id UUID,
  p_staff_id UUID,
  p_items JSONB,
  p_idempotency_key TEXT,
  p_notes TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing UUID;
  v_tbl public.restaurant_tables%ROWTYPE;
  v_sess public.table_sessions%ROWTYPE;
  v_order_id UUID;
  v_order_num TEXT;
  v_status TEXT;
  v_item JSONB;
  v_prod public.products%ROWTYPE;
  v_qty INT;
  v_opt_id TEXT;
  v_opt_total INT;
  v_line_total INT;
  v_order_item_id UUID;
  v_opt_meta RECORD;
  v_sub INT := 0;
  v_gen INT;
  v_notes TEXT;
  v_item_notes TEXT;
BEGIN
  SELECT id INTO v_existing FROM public.orders WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN public.json_order_by_id(v_existing);
  END IF;

  SELECT * INTO v_tbl FROM public.restaurant_tables WHERE id = p_table_id AND lifecycle_status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Table not available.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_sess FROM public.table_sessions
  WHERE table_id = v_tbl.id AND status IN ('open', 'checkout_locked')
  FOR UPDATE;

  IF FOUND THEN
    IF v_sess.status = 'checkout_locked' THEN
      RAISE EXCEPTION 'This table is locked for billing. Please wait for staff to reopen it.' USING ERRCODE = '55000';
    END IF;
  ELSE
    SELECT COALESCE(MAX(generation), 0) + 1 INTO v_gen
    FROM public.table_sessions WHERE table_id = v_tbl.id;

    INSERT INTO public.table_sessions(table_id, generation, status)
    VALUES (v_tbl.id, v_gen, 'open')
    RETURNING * INTO v_sess;
  END IF;

  v_order_num := 'CG-' || LPAD(public.next_counter('order')::text, 4, '0');
  v_status := CASE WHEN p_source = 'qr' THEN 'pending' ELSE 'accepted' END;
  v_notes := LEFT(COALESCE(p_notes, ''), 160);

  INSERT INTO public.orders(
    order_number, table_id, session_id, guest_session_id, source,
    created_by_staff_id, status, subtotal_paisa, notes, idempotency_key
  ) VALUES (
    v_order_num, v_tbl.id, v_sess.id, p_guest_session_id, p_source,
    p_staff_id, v_status, 0, v_notes, p_idempotency_key
  ) RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO v_prod FROM public.products
    WHERE id = (v_item->>'productId')::uuid AND is_archived = false AND is_available = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'One of the selected items is currently unavailable.' USING ERRCODE = '22023';
    END IF;

    v_qty := GREATEST(1, LEAST(50, COALESCE((v_item->>'quantity')::int, 1)));
    v_item_notes := LEFT(COALESCE(v_item->>'notes', ''), 120);
    v_opt_total := 0;

    INSERT INTO public.order_items(
      order_id, product_id, product_name, product_name_ne,
      unit_price_paisa, quantity, options_total_paisa, line_total_paisa, notes
    ) VALUES (
      v_order_id, v_prod.id, v_prod.name, v_prod.name_ne,
      v_prod.price_paisa, v_qty, 0, v_prod.price_paisa * v_qty, v_item_notes
    ) RETURNING id INTO v_order_item_id;

    IF jsonb_typeof(v_item->'optionIds') = 'array' THEN
      FOR v_opt_id IN SELECT jsonb_array_elements_text(v_item->'optionIds') LOOP
        SELECT * INTO v_opt_meta FROM public.resolve_option_meta(v_opt_id);
        IF FOUND THEN
          INSERT INTO public.order_item_options(order_item_id, group_id, option_id, label, label_ne, price_delta_paisa)
          VALUES (v_order_item_id, v_opt_meta.group_id, v_opt_id, v_opt_meta.label, v_opt_meta.label_ne, v_opt_meta.price_delta_paisa);
          v_opt_total := v_opt_total + v_opt_meta.price_delta_paisa;
        END IF;
      END LOOP;
    END IF;

    v_line_total := (v_prod.price_paisa + v_opt_total) * v_qty;
    UPDATE public.order_items
    SET options_total_paisa = v_opt_total, line_total_paisa = v_line_total
    WHERE id = v_order_item_id;
    v_sub := v_sub + v_line_total;
  END LOOP;

  IF v_sub <= 0 THEN
    RAISE EXCEPTION 'Order must include at least one valid item.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders SET subtotal_paisa = v_sub WHERE id = v_order_id;

  INSERT INTO public.notifications(type, title, title_ne, message, message_ne, table_id, table_name, ref_id)
  VALUES (
    CASE WHEN p_source = 'qr' THEN 'new_qr_order' ELSE 'order_updated' END,
    CASE WHEN p_source = 'qr' THEN 'New QR order · ' || v_order_num ELSE 'New order · ' || v_order_num END,
    CASE WHEN p_source = 'qr' THEN 'नयाँ QR अर्डर · ' || v_order_num ELSE 'नयाँ अर्डर · ' || v_order_num END,
    v_tbl.name || ' placed Rs. ' || ROUND(v_sub::numeric / 100)::text,
    v_tbl.name_ne || ' ले रु ' || ROUND(v_sub::numeric / 100)::text || ' को अर्डर राख्यो',
    v_tbl.id,
    v_tbl.name,
    v_order_id::text
  );

  RETURN public.json_order_by_id(v_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_place_guest_order(
  p_guest_session_id UUID,
  p_table_token TEXT,
  p_items JSONB,
  p_idempotency_key TEXT,
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_gs public.guest_sessions%ROWTYPE;
  v_tbl public.restaurant_tables%ROWTYPE;
  v_shop public.shop_settings%ROWTYPE;
BEGIN
  SELECT * INTO v_shop FROM public.shop_settings WHERE id = 1;
  IF NOT v_shop.shop_open OR NOT v_shop.online_ordering_enabled THEN
    RAISE EXCEPTION 'Online QR ordering is temporarily paused.' USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_gs FROM public.guest_sessions WHERE id = p_guest_session_id;
  IF NOT FOUND OR v_gs.revoked_at IS NOT NULL OR v_gs.expires_at <= now() OR v_gs.table_token_snapshot <> p_table_token THEN
    RAISE EXCEPTION 'Session expired. Please rescan the QR code on your table.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_tbl FROM public.restaurant_tables WHERE id = v_gs.table_id AND qr_token = p_table_token AND lifecycle_status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid table QR code.' USING ERRCODE = '28000';
  END IF;

  RETURN public.internal_place_order(v_tbl.id, 'qr', v_gs.id, NULL, p_items, p_idempotency_key, p_notes);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_create_waiter_request(
  p_guest_session_id UUID,
  p_table_token TEXT,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_gs public.guest_sessions%ROWTYPE;
  v_tbl public.restaurant_tables%ROWTYPE;
  v_sess_id UUID;
  v_req public.waiter_requests%ROWTYPE;
  v_num TEXT;
BEGIN
  IF p_reason NOT IN ('take_order', 'bring_water', 'need_assistance', 'modify_order', 'request_bill') THEN
    RAISE EXCEPTION 'Invalid request reason.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_gs FROM public.guest_sessions WHERE id = p_guest_session_id;
  IF NOT FOUND OR v_gs.revoked_at IS NOT NULL OR v_gs.expires_at <= now() OR v_gs.table_token_snapshot <> p_table_token THEN
    RAISE EXCEPTION 'Session expired. Please rescan your table QR code.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_tbl FROM public.restaurant_tables WHERE id = v_gs.table_id AND qr_token = p_table_token AND lifecycle_status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid table QR code.' USING ERRCODE = '28000';
  END IF;

  SELECT id INTO v_sess_id FROM public.table_sessions WHERE table_id = v_tbl.id AND status IN ('open', 'checkout_locked') LIMIT 1;
  v_num := 'REQ-' || LPAD(public.next_counter('request')::text, 4, '0');

  INSERT INTO public.waiter_requests(request_number, table_id, session_id, guest_session_id, reason, status)
  VALUES (v_num, v_tbl.id, v_sess_id, v_gs.id, p_reason, 'open')
  RETURNING * INTO v_req;

  INSERT INTO public.notifications(type, title, title_ne, message, message_ne, table_id, table_name, ref_id)
  VALUES (
    'waiter_request',
    'Waiter call · ' || v_tbl.name,
    'वेटर कल · ' || v_tbl.name_ne,
    v_num || ' (' || replace(p_reason, '_', ' ') || ')',
    v_num || ' (' || replace(p_reason, '_', ' ') || ')',
    v_tbl.id,
    v_tbl.name,
    v_req.id::text
  );

  RETURN jsonb_build_object(
    'id', v_req.id,
    'requestNumber', v_req.request_number,
    'tableId', v_req.table_id,
    'tableName', v_tbl.name,
    'sessionId', v_req.session_id,
    'guestSessionId', v_req.guest_session_id,
    'reason', v_req.reason,
    'status', v_req.status,
    'acknowledgedById', NULL,
    'acknowledgedByName', NULL,
    'acknowledgedAt', NULL,
    'completedById', NULL,
    'completedByName', NULL,
    'completedAt', NULL,
    'createdAt', v_req.created_at,
    'updatedAt', v_req.updated_at
  );
END;
$$;

-- 6. Staff RPCs (authenticated active staff)
CREATE OR REPLACE FUNCTION public.rpc_get_staff_snapshot()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin BOOLEAN;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;
  v_admin := public.is_admin();

  RETURN jsonb_build_object(
    'mode', 'supabase',
    'businessDate', public.ktm_today()::text,
    'shop', public.json_shop(),
    'categories', public.json_categories(false),
    'products', public.json_products(false),
    'tables', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id,
        'code', t.code,
        'name', t.name,
        'nameNe', t.name_ne,
        'seats', t.seats,
        'lifecycleStatus', t.lifecycle_status,
        'qrToken', t.qr_token,
        'qrTokenVersion', t.qr_token_version,
        'activeSessionId', (
          SELECT s.id FROM public.table_sessions s
          WHERE s.table_id = t.id AND s.status IN ('open', 'checkout_locked')
          LIMIT 1
        ),
        'createdAt', t.created_at,
        'updatedAt', t.updated_at
      ) ORDER BY t.code)
      FROM public.restaurant_tables t
    ), '[]'::jsonb),
    'sessions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', s.id,
        'tableId', s.table_id,
        'visitNumber', s.visit_number,
        'generation', s.generation,
        'status', s.status,
        'discountType', s.discount_type,
        'discountValue', s.discount_value,
        'openedAt', s.opened_at,
        'lockedAt', s.locked_at,
        'lockedById', s.locked_by,
        'lockedByName', s.locked_by_name,
        'closedAt', s.closed_at,
        'closedReason', s.closed_reason
      ) ORDER BY s.opened_at DESC)
      FROM public.table_sessions s
      WHERE s.status IN ('open', 'checkout_locked') OR s.opened_at >= now() - interval '7 days'
    ), '[]'::jsonb),
    'orders', COALESCE((
      SELECT jsonb_agg(public.json_order_by_id(o.id) ORDER BY o.created_at DESC)
      FROM public.orders o
      WHERE o.created_at >= now() - interval '14 days'
         OR EXISTS (SELECT 1 FROM public.table_sessions s WHERE s.id = o.session_id AND s.status IN ('open', 'checkout_locked'))
    ), '[]'::jsonb),
    'waiterRequests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id,
        'requestNumber', r.request_number,
        'tableId', r.table_id,
        'tableName', t.name,
        'sessionId', r.session_id,
        'guestSessionId', r.guest_session_id,
        'reason', r.reason,
        'status', r.status,
        'acknowledgedById', r.acknowledged_by,
        'acknowledgedByName', pa.display_name,
        'acknowledgedAt', r.acknowledged_at,
        'completedById', r.completed_by,
        'completedByName', pc.display_name,
        'completedAt', r.completed_at,
        'createdAt', r.created_at,
        'updatedAt', r.updated_at
      ) ORDER BY r.created_at DESC)
      FROM public.waiter_requests r
      JOIN public.restaurant_tables t ON t.id = r.table_id
      LEFT JOIN public.profiles pa ON pa.id = r.acknowledged_by
      LEFT JOIN public.profiles pc ON pc.id = r.completed_by
      WHERE r.created_at >= now() - interval '7 days' OR r.status <> 'completed'
    ), '[]'::jsonb),
    'bills', CASE WHEN v_admin THEN COALESCE((
      SELECT jsonb_agg(public.json_bill_by_id(b.id) ORDER BY b.created_at DESC)
      FROM public.bills b
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'payments', CASE WHEN v_admin THEN COALESCE((
      SELECT jsonb_agg(public.json_payment_by_id(p.id) ORDER BY p.created_at ASC)
      FROM public.payments p
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'credits', CASE WHEN v_admin THEN COALESCE((
      SELECT jsonb_agg(public.json_credit_by_id(c.id) ORDER BY c.created_at DESC)
      FROM public.customer_credits c
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'notifications', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', n.id,
        'type', n.type,
        'title', n.title,
        'titleNe', n.title_ne,
        'message', n.message,
        'messageNe', n.message_ne,
        'tableId', n.table_id,
        'tableName', n.table_name,
        'refId', n.ref_id,
        'isRead', n.is_read,
        'createdAt', n.created_at
      ) ORDER BY n.created_at DESC)
      FROM (SELECT * FROM public.notifications ORDER BY created_at DESC LIMIT 80) n
    ), '[]'::jsonb),
    'activityLogs', CASE WHEN v_admin THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', l.id,
        'actorId', COALESCE(l.actor_id::text, 'system'),
        'actorName', l.actor_name,
        'actorRole', l.actor_role,
        'action', l.action,
        'entityType', l.entity_type,
        'entityId', l.entity_id,
        'summary', l.summary,
        'createdAt', l.created_at
      ) ORDER BY l.created_at DESC)
      FROM (SELECT * FROM public.activity_logs ORDER BY created_at DESC LIMIT 120) l
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'staffProfiles', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', pr.id,
        'username', pr.username,
        'displayName', pr.display_name,
        'role', pr.role,
        'isActive', pr.is_active,
        'isDemoSample', false,
        'createdAt', pr.created_at,
        'updatedAt', pr.updated_at
      ) ORDER BY pr.role, pr.display_name)
      FROM public.profiles pr
    ), '[]'::jsonb),
    'syncedAt', now()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_place_staff_order(
  p_table_id UUID,
  p_source TEXT,
  p_items JSONB,
  p_idempotency_key TEXT,
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;
  IF p_source NOT IN ('waiter', 'admin_pos') THEN
    RAISE EXCEPTION 'Invalid order source.' USING ERRCODE = '22023';
  END IF;
  IF p_source = 'admin_pos' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required for Counter POS.' USING ERRCODE = '42501';
  END IF;
  RETURN public.internal_place_order(p_table_id, p_source, NULL, auth.uid(), p_items, p_idempotency_key, p_notes);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_order_status(
  p_order_id UUID,
  p_status TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ord public.orders%ROWTYPE;
  v_allowed BOOLEAN := false;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_ord FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002'; END IF;

  IF v_ord.status = p_status THEN RETURN public.json_order_by_id(v_ord.id); END IF;
  IF v_ord.status = 'pending' AND p_status IN ('accepted', 'cancelled') THEN v_allowed := true;
  ELSIF v_ord.status = 'accepted' AND p_status IN ('preparing', 'cancelled') THEN v_allowed := true;
  ELSIF v_ord.status = 'preparing' AND p_status IN ('ready', 'cancelled') THEN v_allowed := true;
  ELSIF v_ord.status = 'ready' AND p_status = 'served' THEN v_allowed := true;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Invalid order status change from % to %.', v_ord.status, p_status USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders
  SET status = p_status, cancel_reason = COALESCE(p_reason, cancel_reason), updated_at = now()
  WHERE id = v_ord.id;

  RETURN public.json_order_by_id(v_ord.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_edit_order_item(
  p_order_id UUID,
  p_item_id UUID,
  p_quantity INT DEFAULT NULL,
  p_is_cancelled BOOLEAN DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ord public.orders%ROWTYPE;
  v_item public.order_items%ROWTYPE;
  v_sess public.table_sessions%ROWTYPE;
  v_new_qty INT;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_ord FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_sess FROM public.table_sessions WHERE id = v_ord.session_id;
  IF v_sess.status <> 'open' THEN RAISE EXCEPTION 'Reopen table before editing items.' USING ERRCODE = '55000'; END IF;
  SELECT * INTO v_item FROM public.order_items WHERE id = p_item_id AND order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order item not found.' USING ERRCODE = 'P0002'; END IF;

  v_new_qty := COALESCE(p_quantity, v_item.quantity);
  IF v_new_qty < 1 OR v_new_qty > 50 THEN RAISE EXCEPTION 'Quantity must be between 1 and 50.' USING ERRCODE = '22023'; END IF;

  UPDATE public.order_items
  SET
    quantity = v_new_qty,
    line_total_paisa = (unit_price_paisa + options_total_paisa) * v_new_qty,
    is_cancelled = COALESCE(p_is_cancelled, is_cancelled),
    cancelled_reason = COALESCE(p_reason, cancelled_reason)
  WHERE id = v_item.id;

  PERFORM public.recalc_order_subtotal(p_order_id);
  RETURN public.json_order_by_id(p_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_transfer_order(
  p_order_id UUID,
  p_target_table_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ord public.orders%ROWTYPE;
  v_target_tbl public.restaurant_tables%ROWTYPE;
  v_target_sess public.table_sessions%ROWTYPE;
  v_gen INT;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_ord FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_target_tbl FROM public.restaurant_tables WHERE id = p_target_table_id AND lifecycle_status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Target table not found.' USING ERRCODE = '22023'; END IF;

  SELECT * INTO v_target_sess FROM public.table_sessions
  WHERE table_id = v_target_tbl.id AND status IN ('open', 'checkout_locked') LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    IF v_target_sess.status = 'checkout_locked' THEN
      RAISE EXCEPTION 'Target table is locked for checkout.' USING ERRCODE = '55000';
    END IF;
  ELSE
    SELECT COALESCE(MAX(generation), 0) + 1 INTO v_gen FROM public.table_sessions WHERE table_id = v_target_tbl.id;
    INSERT INTO public.table_sessions(table_id, generation, status) VALUES (v_target_tbl.id, v_gen, 'open') RETURNING * INTO v_target_sess;
  END IF;

  UPDATE public.orders SET table_id = v_target_tbl.id, session_id = v_target_sess.id, updated_at = now() WHERE id = v_ord.id;
  RETURN public.json_order_by_id(v_ord.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_waiter_request(
  p_request_id UUID,
  p_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_r public.waiter_requests%ROWTYPE;
  v_t public.restaurant_tables%ROWTYPE;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('acknowledged', 'completed') THEN RAISE EXCEPTION 'Invalid status.' USING ERRCODE = '22023'; END IF;
  UPDATE public.waiter_requests
  SET
    status = p_status,
    acknowledged_by = CASE WHEN p_status = 'acknowledged' OR acknowledged_by IS NULL THEN auth.uid() ELSE acknowledged_by END,
    acknowledged_at = CASE WHEN acknowledged_at IS NULL THEN now() ELSE acknowledged_at END,
    completed_by = CASE WHEN p_status = 'completed' THEN auth.uid() ELSE completed_by END,
    completed_at = CASE WHEN p_status = 'completed' THEN now() ELSE completed_at END,
    updated_at = now()
  WHERE id = p_request_id
  RETURNING * INTO v_r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_t FROM public.restaurant_tables WHERE id = v_r.table_id;

  RETURN jsonb_build_object(
    'id', v_r.id, 'requestNumber', v_r.request_number, 'tableId', v_r.table_id, 'tableName', v_t.name,
    'sessionId', v_r.session_id, 'guestSessionId', v_r.guest_session_id, 'reason', v_r.reason,
    'status', v_r.status, 'acknowledgedById', v_r.acknowledged_by, 'acknowledgedAt', v_r.acknowledged_at,
    'completedById', v_r.completed_by, 'completedAt', v_r.completed_at, 'createdAt', v_r.created_at, 'updatedAt', v_r.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_mark_notifications_read(p_id UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501'; END IF;
  IF p_id IS NULL THEN
    UPDATE public.notifications SET is_read = true WHERE is_read = false;
  ELSE
    UPDATE public.notifications SET is_read = true WHERE id = p_id;
  END IF;
END;
$$;

-- 7. Admin RPCs (is_admin() strictly required)
CREATE OR REPLACE FUNCTION public.rpc_create_table(p_name TEXT DEFAULT NULL, p_seats INT DEFAULT 4)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_next_num INT;
  v_code TEXT;
  v_name TEXT;
  v_tbl public.restaurant_tables%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  SELECT COALESCE(MAX(CASE WHEN code ~ '^\d+$' THEN code::int ELSE 0 END), 0) + 1 INTO v_next_num FROM public.restaurant_tables;
  v_code := LPAD(v_next_num::text, 2, '0');
  v_name := COALESCE(NULLIF(TRIM(p_name), ''), 'Table ' || v_code);
  INSERT INTO public.restaurant_tables(code, name, name_ne, seats)
  VALUES (v_code, v_name, 'टेबल ' || public.ne_digits(v_code), GREATEST(1, LEAST(20, p_seats)))
  RETURNING * INTO v_tbl;
  RETURN jsonb_build_object(
    'id', v_tbl.id, 'code', v_tbl.code, 'name', v_tbl.name, 'nameNe', v_tbl.name_ne,
    'seats', v_tbl.seats, 'lifecycleStatus', v_tbl.lifecycle_status, 'qrToken', v_tbl.qr_token,
    'qrTokenVersion', v_tbl.qr_token_version, 'activeSessionId', NULL,
    'createdAt', v_tbl.created_at, 'updatedAt', v_tbl.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_rotate_table_qr(p_table_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tbl public.restaurant_tables%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  UPDATE public.restaurant_tables
  SET qr_token = encode(gen_random_bytes(16), 'hex'), qr_token_version = qr_token_version + 1, updated_at = now()
  WHERE id = p_table_id
  RETURNING * INTO v_tbl;
  IF NOT FOUND THEN RAISE EXCEPTION 'Table not found.' USING ERRCODE = 'P0002'; END IF;
  UPDATE public.guest_sessions SET revoked_at = now() WHERE table_id = v_tbl.id AND revoked_at IS NULL;
  RETURN jsonb_build_object(
    'id', v_tbl.id, 'code', v_tbl.code, 'name', v_tbl.name, 'nameNe', v_tbl.name_ne,
    'seats', v_tbl.seats, 'lifecycleStatus', v_tbl.lifecycle_status, 'qrToken', v_tbl.qr_token,
    'qrTokenVersion', v_tbl.qr_token_version,
    'activeSessionId', (SELECT id FROM public.table_sessions WHERE table_id = v_tbl.id AND status IN ('open','checkout_locked') LIMIT 1),
    'createdAt', v_tbl.created_at, 'updatedAt', v_tbl.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_table(
  p_table_id UUID,
  p_name TEXT DEFAULT NULL,
  p_name_ne TEXT DEFAULT NULL,
  p_seats INT DEFAULT NULL,
  p_lifecycle_status TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tbl public.restaurant_tables%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  UPDATE public.restaurant_tables
  SET
    name = COALESCE(NULLIF(TRIM(p_name), ''), name),
    name_ne = COALESCE(NULLIF(TRIM(p_name_ne), ''), name_ne),
    seats = COALESCE(p_seats, seats),
    lifecycle_status = COALESCE(p_lifecycle_status, lifecycle_status),
    updated_at = now()
  WHERE id = p_table_id
  RETURNING * INTO v_tbl;
  IF NOT FOUND THEN RAISE EXCEPTION 'Table not found.' USING ERRCODE = 'P0002'; END IF;
  RETURN jsonb_build_object(
    'id', v_tbl.id, 'code', v_tbl.code, 'name', v_tbl.name, 'nameNe', v_tbl.name_ne,
    'seats', v_tbl.seats, 'lifecycleStatus', v_tbl.lifecycle_status, 'qrToken', v_tbl.qr_token,
    'qrTokenVersion', v_tbl.qr_token_version,
    'activeSessionId', (SELECT id FROM public.table_sessions WHERE table_id = v_tbl.id AND status IN ('open','checkout_locked') LIMIT 1),
    'createdAt', v_tbl.created_at, 'updatedAt', v_tbl.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_manage_empty_visit(p_table_id UUID, p_action TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sess public.table_sessions%ROWTYPE;
  v_gen INT;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_sess FROM public.table_sessions WHERE table_id = p_table_id AND status IN ('open','checkout_locked') LIMIT 1 FOR UPDATE;
  IF p_action = 'open' THEN
    IF FOUND THEN RETURN to_jsonb(v_sess); END IF;
    SELECT COALESCE(MAX(generation), 0) + 1 INTO v_gen FROM public.table_sessions WHERE table_id = p_table_id;
    INSERT INTO public.table_sessions(table_id, generation, status) VALUES (p_table_id, v_gen, 'open') RETURNING * INTO v_sess;
    RETURN jsonb_build_object('id', v_sess.id, 'tableId', v_sess.table_id, 'visitNumber', v_sess.visit_number, 'generation', v_sess.generation, 'status', v_sess.status, 'discountType', v_sess.discount_type, 'discountValue', v_sess.discount_value, 'openedAt', v_sess.opened_at);
  ELSIF p_action = 'close' THEN
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM public.orders WHERE session_id = v_sess.id AND status <> 'cancelled') THEN
      RAISE EXCEPTION 'Cannot close a visit with active orders. Use Billing instead.' USING ERRCODE = '55000';
    END IF;
    UPDATE public.table_sessions SET status = 'closed', closed_at = now(), closed_reason = 'empty_closed', updated_at = now() WHERE id = v_sess.id;
    UPDATE public.guest_sessions SET revoked_at = now() WHERE table_id = p_table_id AND revoked_at IS NULL;
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'Invalid action.' USING ERRCODE = '22023';
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_merge_visits(p_source_table_id UUID, p_target_table_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_src public.table_sessions%ROWTYPE;
  v_tgt public.table_sessions%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  IF p_source_table_id = p_target_table_id THEN RAISE EXCEPTION 'Select two different tables.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_src FROM public.table_sessions WHERE table_id = p_source_table_id AND status = 'open' FOR UPDATE;
  SELECT * INTO v_tgt FROM public.table_sessions WHERE table_id = p_target_table_id AND status = 'open' FOR UPDATE;
  IF v_src.id IS NULL OR v_tgt.id IS NULL THEN
    RAISE EXCEPTION 'Both tables must have open visits to merge.' USING ERRCODE = '55000';
  END IF;
  UPDATE public.orders SET table_id = p_target_table_id, session_id = v_tgt.id, updated_at = now() WHERE session_id = v_src.id;
  UPDATE public.table_sessions SET status = 'closed', closed_at = now(), closed_reason = 'merged', updated_at = now() WHERE id = v_src.id;
  UPDATE public.guest_sessions SET revoked_at = now() WHERE table_id = p_source_table_id AND revoked_at IS NULL;
  RETURN jsonb_build_object('id', v_tgt.id, 'tableId', v_tgt.table_id, 'visitNumber', v_tgt.visit_number, 'generation', v_tgt.generation, 'status', v_tgt.status, 'discountType', v_tgt.discount_type, 'discountValue', v_tgt.discount_value, 'openedAt', v_tgt.opened_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_lock_checkout(p_table_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sess public.table_sessions%ROWTYPE;
  v_name TEXT;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_sess FROM public.table_sessions WHERE table_id = p_table_id AND status IN ('open','checkout_locked') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No active visit on this table.' USING ERRCODE = '55000'; END IF;
  IF EXISTS (SELECT 1 FROM public.orders WHERE session_id = v_sess.id AND status NOT IN ('served', 'cancelled')) THEN
    RAISE EXCEPTION 'Every order must be served or cancelled before locking for checkout.' USING ERRCODE = '55000';
  END IF;
  SELECT display_name INTO v_name FROM public.profiles WHERE id = auth.uid();
  UPDATE public.table_sessions
  SET status = 'checkout_locked', locked_at = now(), locked_by = auth.uid(), locked_by_name = COALESCE(v_name, 'Admin'), updated_at = now()
  WHERE id = v_sess.id
  RETURNING * INTO v_sess;
  RETURN jsonb_build_object('id', v_sess.id, 'tableId', v_sess.table_id, 'visitNumber', v_sess.visit_number, 'generation', v_sess.generation, 'status', v_sess.status, 'discountType', v_sess.discount_type, 'discountValue', v_sess.discount_value, 'openedAt', v_sess.opened_at, 'lockedAt', v_sess.locked_at, 'lockedById', v_sess.locked_by, 'lockedByName', v_sess.locked_by_name);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_reopen_checkout(p_table_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sess public.table_sessions%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  UPDATE public.table_sessions
  SET status = 'open', locked_at = NULL, locked_by = NULL, locked_by_name = NULL, updated_at = now()
  WHERE table_id = p_table_id AND status = 'checkout_locked'
  RETURNING * INTO v_sess;
  IF NOT FOUND THEN RAISE EXCEPTION 'Table is not locked for checkout.' USING ERRCODE = '55000'; END IF;
  RETURN jsonb_build_object('id', v_sess.id, 'tableId', v_sess.table_id, 'visitNumber', v_sess.visit_number, 'generation', v_sess.generation, 'status', v_sess.status, 'discountType', v_sess.discount_type, 'discountValue', v_sess.discount_value, 'openedAt', v_sess.opened_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_set_discount(p_table_id UUID, p_discount_type TEXT, p_discount_value INT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sess public.table_sessions%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  IF p_discount_type NOT IN ('none', 'fixed', 'percent') OR p_discount_value < 0 THEN
    RAISE EXCEPTION 'Invalid discount.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.table_sessions
  SET discount_type = p_discount_type, discount_value = CASE WHEN p_discount_type = 'none' THEN 0 ELSE p_discount_value END, updated_at = now()
  WHERE table_id = p_table_id AND status IN ('open', 'checkout_locked')
  RETURNING * INTO v_sess;
  IF NOT FOUND THEN RAISE EXCEPTION 'No active visit found.' USING ERRCODE = '55000'; END IF;
  RETURN jsonb_build_object('id', v_sess.id, 'tableId', v_sess.table_id, 'visitNumber', v_sess.visit_number, 'generation', v_sess.generation, 'status', v_sess.status, 'discountType', v_sess.discount_type, 'discountValue', v_sess.discount_value, 'openedAt', v_sess.opened_at);
END;
$$;

-- Helper to snapshot bill from a locked session
CREATE OR REPLACE FUNCTION public.internal_create_bill(
  p_session public.table_sessions,
  p_table public.restaurant_tables,
  p_status TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_shop public.shop_settings%ROWTYPE;
  v_sub INT;
  v_totals RECORD;
  v_bill_id UUID;
  v_bill_num TEXT;
BEGIN
  SELECT * INTO v_shop FROM public.shop_settings WHERE id = 1;
  SELECT COALESCE(SUM(oi.line_total_paisa), 0)::int INTO v_sub
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE o.session_id = p_session.id AND o.status <> 'cancelled' AND oi.is_cancelled = false;

  SELECT * INTO v_totals FROM public.compute_bill_totals(
    v_sub, p_session.discount_type, p_session.discount_value,
    v_shop.service_enabled, v_shop.service_rate_bps, v_shop.tax_enabled, v_shop.vat_rate_bps
  );

  v_bill_num := 'INV-' || LPAD(public.next_counter('bill')::text, 4, '0');
  INSERT INTO public.bills(
    bill_number, session_id, table_id, table_name,
    subtotal_paisa, discount_type, discount_value, discount_paisa,
    service_enabled, service_rate_bps, service_paisa,
    tax_enabled, vat_rate_bps, vat_paisa, grand_total_paisa,
    status, issued_by, business_date
  ) VALUES (
    v_bill_num, p_session.id, p_table.id, p_table.name,
    v_sub, p_session.discount_type, p_session.discount_value, v_totals.discount_paisa,
    v_shop.service_enabled, v_shop.service_rate_bps, v_totals.service_paisa,
    v_shop.tax_enabled, v_shop.vat_rate_bps, v_totals.vat_paisa, v_totals.grand_total_paisa,
    p_status, auth.uid(), public.ktm_today()
  ) RETURNING id INTO v_bill_id;

  INSERT INTO public.bill_items(bill_id, product_id, product_name, product_name_ne, unit_price_paisa, quantity, options_label, line_total_paisa)
  SELECT
    v_bill_id, oi.product_id, oi.product_name, oi.product_name_ne,
    oi.unit_price_paisa + oi.options_total_paisa, oi.quantity,
    COALESCE((SELECT string_agg(op.label, ', ') FROM public.order_item_options op WHERE op.order_item_id = oi.id), ''),
    oi.line_total_paisa
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE o.session_id = p_session.id AND o.status <> 'cancelled' AND oi.is_cancelled = false;

  RETURN v_bill_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_settle_checkout(
  p_table_id UUID,
  p_method TEXT,
  p_amount_received_paisa INT,
  p_digital_verified BOOLEAN,
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.payments%ROWTYPE;
  v_tbl public.restaurant_tables%ROWTYPE;
  v_sess public.table_sessions%ROWTYPE;
  v_bill_id UUID;
  v_bill public.bills%ROWTYPE;
  v_pay_id UUID;
  v_rcp TEXT;
  v_received INT;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_existing FROM public.payments WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object('bill', public.json_bill_by_id(v_existing.bill_id), 'payment', public.json_payment_by_id(v_existing.id));
  END IF;

  IF p_method NOT IN ('cash','esewa','khalti','bank_qr','other') THEN RAISE EXCEPTION 'Invalid payment method.' USING ERRCODE = '22023'; END IF;
  IF p_method <> 'cash' AND NOT COALESCE(p_digital_verified, false) THEN
    RAISE EXCEPTION 'Verify digital payment before confirming.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_tbl FROM public.restaurant_tables WHERE id = p_table_id;
  SELECT * INTO v_sess FROM public.table_sessions WHERE table_id = p_table_id AND status = 'checkout_locked' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lock the table for checkout before confirming payment.' USING ERRCODE = '55000'; END IF;

  v_bill_id := public.internal_create_bill(v_sess, v_tbl, 'paid');
  SELECT * INTO v_bill FROM public.bills WHERE id = v_bill_id;

  v_received := CASE WHEN p_method = 'cash' THEN p_amount_received_paisa ELSE v_bill.grand_total_paisa END;
  IF v_received < v_bill.grand_total_paisa THEN
    RAISE EXCEPTION 'Received amount is less than grand total.' USING ERRCODE = '22023';
  END IF;

  v_rcp := 'RCP-' || LPAD(public.next_counter('receipt')::text, 4, '0');
  INSERT INTO public.payments(
    receipt_number, bill_id, credit_id, table_name, method,
    amount_due_paisa, amount_received_paisa, change_paisa, digital_verified,
    confirmed_by, business_date, idempotency_key
  ) VALUES (
    v_rcp, v_bill_id, NULL, v_tbl.name, p_method,
    v_bill.grand_total_paisa, v_received, v_received - v_bill.grand_total_paisa, (p_method <> 'cash'),
    auth.uid(), public.ktm_today(), p_idempotency_key
  ) RETURNING id INTO v_pay_id;

  UPDATE public.table_sessions SET status = 'closed', closed_at = now(), closed_reason = 'paid', updated_at = now() WHERE id = v_sess.id;
  UPDATE public.guest_sessions SET revoked_at = now() WHERE table_id = v_tbl.id AND revoked_at IS NULL;

  INSERT INTO public.activity_logs(actor_id, actor_name, actor_role, action, entity_type, entity_id, summary)
  VALUES (auth.uid(), COALESCE((SELECT display_name FROM public.profiles WHERE id = auth.uid()), 'Admin'), 'admin', 'payment_settled', 'payment', v_pay_id::text, v_rcp || ' collected Rs. ' || ROUND(v_bill.grand_total_paisa::numeric / 100)::text || ' (' || p_method || ')');

  RETURN jsonb_build_object('bill', public.json_bill_by_id(v_bill_id), 'payment', public.json_payment_by_id(v_pay_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_issue_credit(
  p_table_id UUID,
  p_customer_ref TEXT,
  p_due_date DATE DEFAULT NULL,
  p_paid_now_paisa INT DEFAULT 0,
  p_paid_now_method TEXT DEFAULT 'cash',
  p_digital_verified BOOLEAN DEFAULT false,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.customer_credits%ROWTYPE;
  v_tbl public.restaurant_tables%ROWTYPE;
  v_sess public.table_sessions%ROWTYPE;
  v_bill_id UUID;
  v_bill public.bills%ROWTYPE;
  v_paid INT := GREATEST(0, COALESCE(p_paid_now_paisa, 0));
  v_method TEXT := COALESCE(NULLIF(p_paid_now_method, ''), 'cash');
  v_credit_id UUID;
  v_crd_num TEXT;
  v_pay_id UUID := NULL;
  v_rcp TEXT;
  v_ref TEXT := TRIM(COALESCE(p_customer_ref, ''));
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  IF LENGTH(v_ref) < 2 THEN RAISE EXCEPTION 'Enter a customer name or account reference.' USING ERRCODE = '22023'; END IF;
  IF p_idempotency_key IS NULL OR LENGTH(p_idempotency_key) < 6 THEN RAISE EXCEPTION 'Missing idempotency key.' USING ERRCODE = '22023'; END IF;

  SELECT * INTO v_existing FROM public.customer_credits WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'bill', public.json_bill_by_id(v_existing.bill_id),
      'credit', public.json_credit_by_id(v_existing.id),
      'payment', CASE WHEN v_existing.upfront_payment_id IS NOT NULL THEN public.json_payment_by_id(v_existing.upfront_payment_id) ELSE NULL END
    );
  END IF;

  SELECT * INTO v_tbl FROM public.restaurant_tables WHERE id = p_table_id;
  SELECT * INTO v_sess FROM public.table_sessions WHERE table_id = p_table_id AND status = 'checkout_locked' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lock the table for checkout before issuing credit.' USING ERRCODE = '55000'; END IF;

  v_bill_id := public.internal_create_bill(v_sess, v_tbl, 'credit');
  SELECT * INTO v_bill FROM public.bills WHERE id = v_bill_id;

  IF v_paid >= v_bill.grand_total_paisa THEN
    RAISE EXCEPTION 'Paid amount covers the full bill. Use regular payment instead.' USING ERRCODE = '22023';
  END IF;
  IF v_paid > 0 AND v_method <> 'cash' AND NOT COALESCE(p_digital_verified, false) THEN
    RAISE EXCEPTION 'Verify digital payment for the upfront amount.' USING ERRCODE = '22023';
  END IF;

  v_crd_num := 'CRD-' || LPAD(public.next_counter('credit')::text, 4, '0');
  INSERT INTO public.customer_credits(
    credit_number, bill_id, table_id, table_name, customer_ref,
    amount_paisa, paid_upfront_paisa, status, issue_date, due_date,
    issued_by, idempotency_key
  ) VALUES (
    v_crd_num, v_bill_id, v_tbl.id, v_tbl.name, v_ref,
    (v_bill.grand_total_paisa - v_paid), v_paid, 'outstanding', public.ktm_today(), p_due_date,
    auth.uid(), p_idempotency_key
  ) RETURNING id INTO v_credit_id;

  IF v_paid > 0 THEN
    v_rcp := 'RCP-' || LPAD(public.next_counter('receipt')::text, 4, '0');
    INSERT INTO public.payments(
      receipt_number, bill_id, credit_id, table_name, method,
      amount_due_paisa, amount_received_paisa, change_paisa, digital_verified,
      confirmed_by, business_date, idempotency_key
    ) VALUES (
      v_rcp, v_bill_id, v_credit_id, v_tbl.name, v_method,
      v_paid, v_paid, 0, (v_method <> 'cash'),
      auth.uid(), public.ktm_today(), p_idempotency_key || ':upfront'
    ) RETURNING id INTO v_pay_id;

    UPDATE public.customer_credits SET upfront_payment_id = v_pay_id WHERE id = v_credit_id;
  END IF;

  UPDATE public.table_sessions SET status = 'closed', closed_at = now(), closed_reason = 'credit', updated_at = now() WHERE id = v_sess.id;
  UPDATE public.guest_sessions SET revoked_at = now() WHERE table_id = v_tbl.id AND revoked_at IS NULL;

  INSERT INTO public.notifications(type, title, title_ne, message, message_ne, table_id, table_name, ref_id)
  VALUES (
    'credit_issued',
    CASE WHEN v_paid > 0 THEN 'Partial udharo · ' || v_crd_num ELSE 'Udharo issued · ' || v_crd_num END,
    CASE WHEN v_paid > 0 THEN 'आंशिक उधारो · ' || v_crd_num ELSE 'उधारो जारी · ' || v_crd_num END,
    v_ref || CASE WHEN v_paid > 0 THEN ' paid Rs. ' || ROUND(v_paid::numeric / 100)::text || ' now, owes Rs. ' ELSE ' owes Rs. ' END || ROUND((v_bill.grand_total_paisa - v_paid)::numeric / 100)::text,
    v_ref || ' · उधारो रु ' || ROUND((v_bill.grand_total_paisa - v_paid)::numeric / 100)::text,
    v_tbl.id, v_tbl.name, v_credit_id::text
  );

  RETURN jsonb_build_object(
    'bill', public.json_bill_by_id(v_bill_id),
    'credit', public.json_credit_by_id(v_credit_id),
    'payment', CASE WHEN v_pay_id IS NOT NULL THEN public.json_payment_by_id(v_pay_id) ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_settle_credit(
  p_credit_id UUID,
  p_method TEXT,
  p_digital_verified BOOLEAN,
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.payments%ROWTYPE;
  v_crd public.customer_credits%ROWTYPE;
  v_pay_id UUID;
  v_rcp TEXT;
  v_today DATE := public.ktm_today();
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_existing FROM public.payments WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object('credit', public.json_credit_by_id(p_credit_id), 'payment', public.json_payment_by_id(v_existing.id));
  END IF;

  SELECT * INTO v_crd FROM public.customer_credits WHERE id = p_credit_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Credit record not found.' USING ERRCODE = 'P0002'; END IF;
  IF v_crd.status = 'paid' THEN RAISE EXCEPTION 'This credit balance has already been settled.' USING ERRCODE = '55000'; END IF;
  IF p_method <> 'cash' AND NOT COALESCE(p_digital_verified, false) THEN
    RAISE EXCEPTION 'Verify digital payment before collecting credit.' USING ERRCODE = '22023';
  END IF;

  v_rcp := 'RCP-' || LPAD(public.next_counter('receipt')::text, 4, '0');
  INSERT INTO public.payments(
    receipt_number, bill_id, credit_id, table_name, method,
    amount_due_paisa, amount_received_paisa, change_paisa, digital_verified,
    confirmed_by, business_date, idempotency_key
  ) VALUES (
    v_rcp, v_crd.bill_id, v_crd.id, v_crd.table_name, p_method,
    v_crd.amount_paisa, v_crd.amount_paisa, 0, (p_method <> 'cash'),
    auth.uid(), v_today, p_idempotency_key
  ) RETURNING id INTO v_pay_id;

  UPDATE public.customer_credits
  SET status = 'paid', settled_at = now(), settled_business_date = v_today, settled_by = auth.uid(),
      settled_method = p_method, settled_payment_id = v_pay_id, settled_receipt_number = v_rcp, updated_at = now()
  WHERE id = v_crd.id;

  UPDATE public.bills SET status = 'paid' WHERE id = v_crd.bill_id;

  RETURN jsonb_build_object('credit', public.json_credit_by_id(v_crd.id), 'payment', public.json_payment_by_id(v_pay_id));
END;
$$;

-- 8. Least-privilege EXECUTE grants
REVOKE ALL ON FUNCTION public.next_counter(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.internal_place_order(UUID, TEXT, UUID, UUID, JSONB, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.internal_create_bill(public.table_sessions, public.restaurant_tables, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.rpc_get_public_menu() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_open_guest_table(TEXT, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_guest_snapshot(UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_place_guest_order(UUID, TEXT, JSONB, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_waiter_request(UUID, TEXT, TEXT) TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.rpc_get_staff_snapshot() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_place_staff_order(UUID, TEXT, JSONB, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_update_order_status(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_edit_order_item(UUID, UUID, INT, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_transfer_order(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_update_waiter_request(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_mark_notifications_read(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_table(TEXT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_update_table(UUID, TEXT, TEXT, INT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_rotate_table_qr(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_manage_empty_visit(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_merge_visits(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_lock_checkout(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reopen_checkout(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_set_discount(UUID, TEXT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_settle_checkout(UUID, TEXT, INT, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_issue_credit(UUID, TEXT, DATE, INT, TEXT, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_settle_credit(UUID, TEXT, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.json_shop() TO anon, authenticated;

-- 9. Enable Supabase Realtime for live cross-device updates (idempotent)
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['orders', 'waiter_requests', 'table_sessions', 'notifications', 'customer_credits', 'payments'] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END LOOP;
END $$;
