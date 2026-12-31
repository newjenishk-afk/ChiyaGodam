-- Chiya Godam: Allow both Admin and Waiter to edit quantities, return/remove items, and cancel orders
-- Run AFTER 0001_initial_schema.sql and 0002_rpc_and_policies.sql in Supabase SQL Editor.
-- Every edit/return/cancel is recorded in public.activity_logs with the staff member's name and role.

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
  v_sess public.table_sessions%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_allowed BOOLEAN := false;
  v_reason TEXT;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = auth.uid();
  SELECT * INTO v_ord FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_sess FROM public.table_sessions WHERE id = v_ord.session_id;
  IF v_sess.status = 'closed' THEN
    RAISE EXCEPTION 'Cannot modify an order on a closed visit.' USING ERRCODE = '55000';
  END IF;

  IF v_ord.status = p_status THEN RETURN public.json_order_by_id(v_ord.id); END IF;
  IF v_ord.status = 'pending' AND p_status IN ('accepted', 'cancelled') THEN v_allowed := true;
  ELSIF v_ord.status = 'accepted' AND p_status IN ('preparing', 'cancelled') THEN v_allowed := true;
  ELSIF v_ord.status = 'preparing' AND p_status IN ('ready', 'cancelled') THEN v_allowed := true;
  ELSIF v_ord.status = 'ready' AND p_status IN ('served', 'cancelled') THEN v_allowed := true;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Invalid order status change from % to %.', v_ord.status, p_status USING ERRCODE = '22023';
  END IF;

  IF p_status = 'cancelled' THEN
    IF v_sess.status <> 'open' THEN
      RAISE EXCEPTION 'Reopen table before cancelling an order.' USING ERRCODE = '55000';
    END IF;
    v_reason := LEFT(COALESCE(NULLIF(TRIM(p_reason), ''), 'Cancelled by ' || COALESCE(v_prof.display_name, 'staff')), 120);
    UPDATE public.order_items
    SET is_cancelled = true, cancelled_reason = v_reason
    WHERE order_id = v_ord.id;

    UPDATE public.orders
    SET status = 'cancelled', cancel_reason = v_reason, subtotal_paisa = 0, updated_at = now()
    WHERE id = v_ord.id;

    INSERT INTO public.activity_logs(actor_id, actor_name, actor_role, action, entity_type, entity_id, summary)
    VALUES (
      auth.uid(),
      COALESCE(v_prof.display_name, 'Staff'),
      COALESCE(v_prof.role, 'waiter'),
      'order_cancelled',
      'order',
      v_ord.id::text,
      v_ord.order_number || ' cancelled (' || v_reason || ')'
    );
  ELSE
    UPDATE public.orders
    SET status = p_status, cancel_reason = COALESCE(p_reason, cancel_reason), updated_at = now()
    WHERE id = v_ord.id;
  END IF;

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
  v_prof public.profiles%ROWTYPE;
  v_new_qty INT;
  v_new_cancelled BOOLEAN;
  v_reason TEXT;
  v_active_count INT;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = auth.uid();
  SELECT * INTO v_ord FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_sess FROM public.table_sessions WHERE id = v_ord.session_id;
  IF v_sess.status <> 'open' THEN
    RAISE EXCEPTION 'Reopen table before editing or returning items.' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO v_item FROM public.order_items WHERE id = p_item_id AND order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order item not found.' USING ERRCODE = 'P0002'; END IF;

  v_new_qty := COALESCE(p_quantity, v_item.quantity);
  IF v_new_qty < 1 OR v_new_qty > 50 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 50.' USING ERRCODE = '22023';
  END IF;

  v_new_cancelled := COALESCE(p_is_cancelled, v_item.is_cancelled);
  v_reason := CASE
    WHEN v_new_cancelled THEN LEFT(COALESCE(NULLIF(TRIM(p_reason), ''), 'Returned / removed by ' || COALESCE(v_prof.display_name, 'staff')), 120)
    ELSE NULL
  END;

  UPDATE public.order_items
  SET
    quantity = v_new_qty,
    line_total_paisa = (unit_price_paisa + options_total_paisa) * v_new_qty,
    is_cancelled = v_new_cancelled,
    cancelled_reason = v_reason
  WHERE id = v_item.id;

  PERFORM public.recalc_order_subtotal(p_order_id);

  SELECT COUNT(*)::int INTO v_active_count
  FROM public.order_items
  WHERE order_id = p_order_id AND is_cancelled = false;

  IF v_active_count = 0 THEN
    UPDATE public.orders
    SET status = 'cancelled', cancel_reason = COALESCE(v_reason, 'All items returned/removed'), updated_at = now()
    WHERE id = p_order_id;
  ELSIF v_ord.status = 'cancelled' AND NOT v_new_cancelled THEN
    UPDATE public.orders
    SET status = 'accepted', cancel_reason = NULL, updated_at = now()
    WHERE id = p_order_id;
  END IF;

  INSERT INTO public.activity_logs(actor_id, actor_name, actor_role, action, entity_type, entity_id, summary)
  VALUES (
    auth.uid(),
    COALESCE(v_prof.display_name, 'Staff'),
    COALESCE(v_prof.role, 'waiter'),
    CASE WHEN v_new_cancelled THEN 'order_item_removed' ELSE 'order_item_edited' END,
    'order',
    v_ord.id::text,
    v_ord.order_number || ' · ' || v_item.product_name || CASE
      WHEN v_new_cancelled THEN ' removed/returned'
      ELSE ' qty -> ' || v_new_qty::text
    END
  );

  RETURN public.json_order_by_id(p_order_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_update_order_status(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_edit_order_item(UUID, UUID, INT, BOOLEAN, TEXT) TO authenticated;
