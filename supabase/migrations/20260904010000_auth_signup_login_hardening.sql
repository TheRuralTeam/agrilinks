-- Keep the RPC contract boolean and derive verified state from auth.users,
-- never from a client assertion.
CREATE OR REPLACE FUNCTION public.sync_user_email_verified(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_confirmed boolean;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT (email_confirmed_at IS NOT NULL)
  INTO v_confirmed
  FROM auth.users
  WHERE id = p_user_id;

  IF COALESCE(v_confirmed, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'EMAIL_NOT_CONFIRMED' USING ERRCODE = '42501';
  END IF;

  UPDATE public.users
  SET email_verified = true,
      updated_at = NOW()
  WHERE id = p_user_id;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_user_email_verified(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_user_email_verified(uuid) TO authenticated, service_role;

-- Signup trigger accepts only an agent referral code. A client-supplied UUID
-- must never choose the referring agent.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_type text;
  v_full_name text;
  v_referred_by_agent_code text;
  v_referred_by_agent_id uuid;
  v_load_capacity_kg numeric;
BEGIN
  v_user_type := NULLIF(NEW.raw_user_meta_data->>'user_type', '');
  v_full_name := COALESCE(
    NULLIF(NEW.raw_user_meta_data->>'full_name', ''),
    NULLIF(NEW.raw_user_meta_data->>'name', ''),
    split_part(NEW.email, '@', 1)
  );

  v_referred_by_agent_code := upper(NULLIF(btrim(NEW.raw_user_meta_data->>'referred_by_agent_code'), ''));
  IF v_referred_by_agent_code IS NOT NULL THEN
    SELECT id
    INTO v_referred_by_agent_id
    FROM public.users
    WHERE user_type = 'agente'
      AND agent_code = v_referred_by_agent_code
    LIMIT 1;
  END IF;

  BEGIN
    v_load_capacity_kg := NULLIF(NEW.raw_user_meta_data->>'load_capacity_kg', '')::numeric;
  EXCEPTION WHEN invalid_text_representation THEN
    v_load_capacity_kg := NULL;
  END;

  INSERT INTO public.users (
    id, email, phone, full_name, identity_document,
    user_type, province_id, municipality_id,
    referred_by_agent_id, email_verified, phone_verified, avatar_url,
    load_capacity_kg, updated_at
  )
  VALUES (
    NEW.id,
    NEW.email,
    NULLIF(NEW.raw_user_meta_data->>'phone', ''),
    v_full_name,
    NULLIF(NEW.raw_user_meta_data->>'identity_document', ''),
    CASE
      WHEN v_user_type IN ('agricultor', 'comprador', 'agente', 'motorista')
        THEN v_user_type::public.user_type_enum
      ELSE NULL
    END,
    NULLIF(NEW.raw_user_meta_data->>'province_id', ''),
    NULLIF(NEW.raw_user_meta_data->>'municipality_id', ''),
    v_referred_by_agent_id,
    NEW.email_confirmed_at IS NOT NULL,
    false,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'avatar_url', ''), NULLIF(NEW.raw_user_meta_data->>'picture', '')),
    v_load_capacity_kg,
    NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    email_verified = public.users.email_verified OR EXCLUDED.email_verified,
    updated_at = NOW();

  BEGIN
    INSERT INTO public.audit_logs (event_type, user_email, user_id, user_type, details, action)
    VALUES (
      'USER_CREATED',
      NEW.email,
      NEW.id,
      v_user_type,
      jsonb_build_object(
        'signup_method', NEW.raw_app_meta_data->>'provider',
        'created_at', NEW.created_at,
        'oauth_email_verified', NEW.email_confirmed_at IS NOT NULL
      ),
      'USER_CREATED'
    )
    ON CONFLICT DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Could not write signup audit log for %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

-- Email confirmation synchronises only the verification flag; it must not
-- replay the complete signup handler or emit a duplicate USER_CREATED event.
CREATE OR REPLACE FUNCTION public.handle_user_email_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL
     AND (OLD.email_confirmed_at IS NULL OR OLD.email_confirmed_at IS DISTINCT FROM NEW.email_confirmed_at) THEN
    UPDATE public.users
    SET email_verified = true,
        updated_at = NOW()
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

DROP TRIGGER IF EXISTS on_auth_user_updated_email ON auth.users;
CREATE TRIGGER on_auth_user_updated_email
AFTER UPDATE OF email_confirmed_at ON auth.users
FOR EACH ROW
WHEN (NEW.email_confirmed_at IS NOT NULL AND (OLD.email_confirmed_at IS NULL OR OLD.email_confirmed_at <> NEW.email_confirmed_at))
EXECUTE FUNCTION public.handle_user_email_verified();

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_user_email_verified() FROM PUBLIC, anon, authenticated;
