-- Allow Admin to manually create Customer Credit (Udharo) entries with name, phone number, amount, due date, and notes.
-- Safe to run multiple times (idempotent).

-- 1. Optional customer phone & notes on customer_credits
ALTER TABLE public.customer_credits
  ADD COLUMN IF NOT EXISTS customer_phone TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';

-- 2. Allow manual credit bills without a table visit session
ALTER TABLE public.bills
  ALTER COLUMN session_id DROP NOT NULL,
  ALTER COLUMN table_id DROP NOT NULL;

ALTER TABLE public.customer_credits
  ALTER COLUMN table_id DROP NOT NULL;

-- 3. Update json_credit_by_id to include customerPhone and notes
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
    'tableId', COALESCE(c.table_id::text, ''),
    'tableName', c.table_name,
    'customerRef', c.customer_ref,
    'customerPhone', c.customer_phone,
    'notes', c.notes,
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

-- 4. Admin RPC: manually create an Udharo (credit) entry with name & phone number
CREATE OR REPLACE FUNCTION public.rpc_create_manual_credit(
  p_customer_name TEXT,
  p_customer_phone TEXT DEFAULT NULL,
  p_amount_paisa INT DEFAULT 0,
  p_due_date DATE DEFAULT NULL,
  p_notes TEXT DEFAULT '',
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.customer_credits%ROWTYPE;
  v_name TEXT := TRIM(COALESCE(p_customer_name, ''));
  v_phone TEXT := NULLIF(TRIM(COALESCE(p_customer_phone, '')), '');
  v_notes TEXT := TRIM(COALESCE(p_notes, ''));
  v_amount INT := COALESCE(p_amount_paisa, 0);
  v_bill_num TEXT;
  v_crd_num TEXT;
  v_bill_id UUID;
  v_credit_id UUID;
  v_item_label TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501';
  END IF;
  IF LENGTH(v_name) < 2 THEN
    RAISE EXCEPTION 'Enter customer name (at least 2 characters).' USING ERRCODE = '22023';
  END IF;
  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'Enter a credit amount greater than Rs. 0.' USING ERRCODE = '22023';
  END IF;
  IF p_idempotency_key IS NULL OR LENGTH(p_idempotency_key) < 6 THEN
    RAISE EXCEPTION 'Missing idempotency key.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.customer_credits WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN public.json_credit_by_id(v_existing.id);
  END IF;

  v_bill_num := 'INV-' || LPAD(public.next_counter('bill')::text, 4, '0');
  v_crd_num := 'CRD-' || LPAD(public.next_counter('credit')::text, 4, '0');
  v_item_label := COALESCE(NULLIF(v_notes, ''), 'Manual Udharo Entry');

  INSERT INTO public.bills(
    bill_number, session_id, table_id, table_name,
    subtotal_paisa, discount_type, discount_value, discount_paisa,
    service_enabled, service_rate_bps, service_paisa,
    tax_enabled, vat_rate_bps, vat_paisa,
    grand_total_paisa, status, issued_by, business_date
  ) VALUES (
    v_bill_num, NULL, NULL, 'Manual Entry',
    v_amount, 'none', 0, 0,
    false, 0, 0,
    false, 0, 0,
    v_amount, 'credit', auth.uid(), public.ktm_today()
  ) RETURNING id INTO v_bill_id;

  INSERT INTO public.bill_items(
    bill_id, product_id, product_name, product_name_ne,
    unit_price_paisa, quantity, options_label, line_total_paisa
  ) VALUES (
    v_bill_id, gen_random_uuid(), v_item_label, v_item_label,
    v_amount, 1, '', v_amount
  );

  INSERT INTO public.customer_credits(
    credit_number, bill_id, table_id, table_name, customer_ref,
    customer_phone, notes, amount_paisa, paid_upfront_paisa,
    status, issue_date, due_date, issued_by, idempotency_key
  ) VALUES (
    v_crd_num, v_bill_id, NULL, 'Manual Entry', v_name,
    v_phone, v_notes, v_amount, 0,
    'outstanding', public.ktm_today(), p_due_date, auth.uid(), p_idempotency_key
  ) RETURNING id INTO v_credit_id;

  INSERT INTO public.notifications(type, title, title_ne, message, message_ne, table_id, table_name, ref_id)
  VALUES (
    'credit_issued',
    'Manual udharo · ' || v_crd_num,
    'म्यानुअल उधारो · ' || v_crd_num,
    v_name || CASE WHEN v_phone IS NOT NULL THEN ' (' || v_phone || ')' ELSE '' END || ' owes Rs. ' || ROUND(v_amount::numeric / 100)::text,
    v_name || ' को उधारो रु ' || ROUND(v_amount::numeric / 100)::text,
    NULL, 'Manual Entry', v_credit_id::text
  );

  INSERT INTO public.activity_logs(actor_id, actor_name, actor_role, action, entity_type, entity_id, summary)
  VALUES (
    auth.uid(),
    COALESCE((SELECT display_name FROM public.profiles WHERE id = auth.uid()), 'Admin'),
    'admin',
    'manual_credit_created',
    'credit',
    v_credit_id::text,
    v_crd_num || ' created manually for ' || v_name || CASE WHEN v_phone IS NOT NULL THEN ' (' || v_phone || ')' ELSE '' END || ' · Rs. ' || ROUND(v_amount::numeric / 100)::text
  );

  RETURN public.json_credit_by_id(v_credit_id);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_manual_credit(TEXT, TEXT, INT, DATE, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_create_manual_credit(TEXT, TEXT, INT, DATE, TEXT, TEXT) TO authenticated;
