-- Chiya Godam: Admin-only Waiter & Staff Account Management RPCs
-- Run AFTER 0001_initial_schema.sql and 0002_rpc_and_policies.sql in Supabase SQL Editor.
-- Allows logged-in Admins to create Waiter/Admin logins directly from Admin -> Staff
-- with zero Edge Functions and zero service_role key in browser code.

CREATE OR REPLACE FUNCTION public.rpc_admin_create_staff(
  p_email TEXT,
  p_password TEXT,
  p_username TEXT,
  p_display_name TEXT,
  p_role TEXT DEFAULT 'waiter'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_username TEXT := LOWER(TRIM(COALESCE(p_username, '')));
  v_name TEXT := TRIM(COALESCE(p_display_name, ''));
  v_role TEXT := LOWER(TRIM(COALESCE(p_role, 'waiter')));
  v_user_id UUID := gen_random_uuid();
  v_now TIMESTAMPTZ := now();
  v_enc_pw TEXT;
  v_prof public.profiles%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('waiter', 'admin') THEN
    RAISE EXCEPTION 'Role must be waiter or admin.' USING ERRCODE = '22023';
  END IF;

  IF v_email = '' OR v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(LENGTH(p_password), 0) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters.' USING ERRCODE = '22023';
  END IF;

  IF LENGTH(v_username) < 2 OR v_username !~ '^[a-z0-9._-]+$' THEN
    RAISE EXCEPTION 'Username must be 2+ lowercase letters, numbers, dots, underscores, or hyphens.' USING ERRCODE = '22023';
  END IF;

  IF LENGTH(v_name) < 2 THEN
    RAISE EXCEPTION 'Enter the staff member full name.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users WHERE LOWER(email) = v_email) THEN
    RAISE EXCEPTION 'An account with this email already exists.' USING ERRCODE = '23505';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE LOWER(username) = v_username) THEN
    RAISE EXCEPTION 'That username is already taken.' USING ERRCODE = '23505';
  END IF;

  v_enc_pw := crypt(p_password, gen_salt('bf'));

  INSERT INTO auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at,
    confirmation_token,
    recovery_token,
    email_change_token_new,
    email_change
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_email,
    v_enc_pw,
    v_now,
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('display_name', v_name, 'username', v_username, 'role', v_role),
    v_now,
    v_now,
    '',
    '',
    '',
    ''
  );

  INSERT INTO auth.identities (
    id,
    user_id,
    provider_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at
  ) VALUES (
    v_user_id,
    v_user_id,
    v_user_id::text,
    jsonb_build_object('sub', v_user_id::text, 'email', v_email, 'email_verified', true),
    'email',
    v_now,
    v_now,
    v_now
  );

  INSERT INTO public.profiles (id, username, display_name, role, is_active)
  VALUES (v_user_id, v_username, v_name, v_role, true)
  RETURNING * INTO v_prof;

  INSERT INTO public.activity_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, summary)
  VALUES (
    auth.uid(),
    COALESCE((SELECT display_name FROM public.profiles WHERE id = auth.uid()), 'Admin'),
    'admin',
    'staff_created',
    'profile',
    v_prof.id::text,
    'Created ' || v_prof.role || ' account for ' || v_prof.display_name || ' (@' || v_prof.username || ')'
  );

  RETURN jsonb_build_object(
    'id', v_prof.id,
    'username', v_prof.username,
    'displayName', v_prof.display_name,
    'role', v_prof.role,
    'isActive', v_prof.is_active,
    'isDemoSample', false,
    'createdAt', v_prof.created_at,
    'updatedAt', v_prof.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_reset_staff_password(
  p_staff_id UUID,
  p_new_password TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(LENGTH(p_new_password), 0) < 6 THEN
    RAISE EXCEPTION 'New password must be at least 6 characters.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = p_staff_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff account not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE auth.users
  SET encrypted_password = crypt(p_new_password, gen_salt('bf')), updated_at = now()
  WHERE id = p_staff_id;

  INSERT INTO public.activity_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, summary)
  VALUES (
    auth.uid(),
    COALESCE((SELECT display_name FROM public.profiles WHERE id = auth.uid()), 'Admin'),
    'admin',
    'staff_password_reset',
    'profile',
    v_prof.id::text,
    'Reset password for ' || v_prof.display_name || ' (@' || v_prof.username || ')'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_toggle_staff_active(
  p_staff_id UUID,
  p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501';
  END IF;

  IF p_staff_id = auth.uid() AND NOT p_is_active THEN
    RAISE EXCEPTION 'You cannot deactivate your own admin account.' USING ERRCODE = '55000';
  END IF;

  UPDATE public.profiles
  SET is_active = p_is_active, updated_at = now()
  WHERE id = p_staff_id
  RETURNING * INTO v_prof;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff account not found.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.activity_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, summary)
  VALUES (
    auth.uid(),
    COALESCE((SELECT display_name FROM public.profiles WHERE id = auth.uid()), 'Admin'),
    'admin',
    CASE WHEN p_is_active THEN 'staff_enabled' ELSE 'staff_disabled' END,
    'profile',
    v_prof.id::text,
    CASE WHEN p_is_active THEN 'Enabled ' ELSE 'Disabled ' END || v_prof.display_name || ' (@' || v_prof.username || ')'
  );

  RETURN jsonb_build_object(
    'id', v_prof.id,
    'username', v_prof.username,
    'displayName', v_prof.display_name,
    'role', v_prof.role,
    'isActive', v_prof.is_active,
    'isDemoSample', false,
    'createdAt', v_prof.created_at,
    'updatedAt', v_prof.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_create_staff(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_reset_staff_password(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_admin_toggle_staff_active(UUID, BOOLEAN) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.rpc_admin_create_staff(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_reset_staff_password(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_toggle_staff_active(UUID, BOOLEAN) TO authenticated;
