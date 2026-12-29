-- =========================================================================
-- Jodjang Phase 2 — Group 1: Growth & Launch
-- Tables: promo_codes, referrals, feedback_messages
-- Columns: users.referral_code, users.referred_by, payment_requests.promo_code / discount_amount
-- RPC: apply_referral_code(p_code text)
-- Safe & idempotent — run once in Supabase SQL Editor
-- =========================================================================

-- 1. Promo Codes table
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  discount_type text NOT NULL DEFAULT 'fixed' CHECK (discount_type IN ('fixed', 'percent')),
  discount_value numeric NOT NULL DEFAULT 0,
  max_uses integer,
  used_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  note text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_promo_codes_code ON public.promo_codes (upper(code));

ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone authenticated can read active promo codes" ON public.promo_codes;
CREATE POLICY "Anyone authenticated can read active promo codes"
  ON public.promo_codes FOR SELECT
  TO authenticated
  USING (is_active = true OR EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'
  ));

DROP POLICY IF EXISTS "Admins can manage promo codes" ON public.promo_codes;
CREATE POLICY "Admins can manage promo codes"
  ON public.promo_codes FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));

-- Add promo tracking columns on payment_requests
ALTER TABLE public.payment_requests
  ADD COLUMN IF NOT EXISTS promo_code text,
  ADD COLUMN IF NOT EXISTS discount_amount numeric DEFAULT 0;

-- 2. Referral System
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS referral_code text,
  ADD COLUMN IF NOT EXISTS referred_by uuid;

-- Backfill unique referral codes for existing users
UPDATE public.users
SET referral_code = 'JOD-' || upper(substr(replace(id::text, '-', ''), 1, 6))
WHERE referral_code IS NULL;

-- Auto-populate referral_code for every newly registered user
CREATE OR REPLACE FUNCTION public.set_default_referral_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.referral_code IS NULL OR trim(NEW.referral_code) = '' THEN
    NEW.referral_code := 'JOD-' || upper(substr(replace(NEW.id::text, '-', ''), 1, 6));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_default_referral_code ON public.users;
CREATE TRIGGER trg_users_default_referral_code
  BEFORE INSERT ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_default_referral_code();

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code
  ON public.users (upper(referral_code))
  WHERE referral_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.referrals (
  id text PRIMARY KEY,
  referrer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  referred_id uuid NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  code_used text NOT NULL,
  bonus_days integer NOT NULL DEFAULT 7,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own referrals" ON public.referrals;
CREATE POLICY "Users can view own referrals"
  ON public.referrals FOR SELECT
  TO authenticated
  USING (referrer_id = auth.uid() OR referred_id = auth.uid() OR EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'
  ));

-- Secure RPC: apply_referral_code — grants +7 bonus days to BOTH referrer & new user
CREATE OR REPLACE FUNCTION public.apply_referral_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_clean text := upper(trim(coalesce(p_code, '')));
  v_referrer_id uuid;
  v_referrer_created_at timestamptz;
  v_me_created_at timestamptz;
  v_is_mutual boolean;
  v_bonus_days integer := 7;
  v_setting_val text;
  v_window_days integer := 7;
  v_window_val text;
  v_already_referred boolean;
  v_sub record;
  v_default_pkg_id text;
  v_new_expiry timestamptz;
BEGIN
  IF v_me IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'กรุณาเข้าสู่ระบบก่อน');
  END IF;

  -- Read dynamic referral bonus days configured by Admin in app_settings (default 7)
  SELECT value INTO v_setting_val
  FROM public.app_settings
  WHERE key = 'referral_bonus_days'
  LIMIT 1;
  IF v_setting_val IS NOT NULL AND v_setting_val ~ '^[0-9]+$' THEN
    v_bonus_days := GREATEST(1, LEAST(365, v_setting_val::integer));
  END IF;

  -- Read dynamic post-signup redeem window days configured by Admin (default 7, 0 = unlimited)
  SELECT value INTO v_window_val
  FROM public.app_settings
  WHERE key = 'referral_redeem_window_days'
  LIMIT 1;
  IF v_window_val IS NOT NULL AND v_window_val ~ '^[0-9]+$' THEN
    v_window_days := LEAST(365, v_window_val::integer);
  END IF;

  IF v_clean = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'กรุณากรอกรหัสแนะนำเพื่อน');
  END IF;

  -- Check if user already redeemed a referral
  SELECT EXISTS(SELECT 1 FROM public.referrals WHERE referred_id = v_me) INTO v_already_referred;
  IF v_already_referred THEN
    RETURN jsonb_build_object('success', false, 'error', 'คุณเคยใช้รหัสแนะนำเพื่อนไปแล้ว');
  END IF;

  -- Find referrer (matches saved referral_code OR deterministic fallback JOD-<first 6 chars of UUID>)
  SELECT id INTO v_referrer_id
  FROM public.users
  WHERE upper(coalesce(referral_code, '')) = v_clean
     OR ('JOD-' || upper(substr(replace(id::text, '-', ''), 1, 6))) = v_clean
  LIMIT 1;

  IF v_referrer_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'ไม่พบรหัสแนะนำเพื่อนนี้');
  END IF;

  IF v_referrer_id = v_me THEN
    RETURN jsonb_build_object('success', false, 'error', 'ไม่สามารถใช้รหัสของตัวเองได้');
  END IF;

  -- Anti-abuse 1: Block mutual/circular referrals (A invites B, then B invites A)
  SELECT EXISTS(
    SELECT 1 FROM public.referrals
    WHERE referrer_id = v_me AND referred_id = v_referrer_id
  ) INTO v_is_mutual;
  IF v_is_mutual THEN
    RETURN jsonb_build_object('success', false, 'error', 'ไม่สามารถใช้รหัสของเพื่อนที่คุณเป็นคนชวนได้');
  END IF;

  -- Anti-abuse 2: Referrer must have registered BEFORE the referred user
  SELECT created_at INTO v_referrer_created_at FROM auth.users WHERE id = v_referrer_id;
  SELECT created_at INTO v_me_created_at FROM auth.users WHERE id = v_me;
  IF v_referrer_created_at IS NOT NULL AND v_me_created_at IS NOT NULL AND v_referrer_created_at > v_me_created_at THEN
    RETURN jsonb_build_object('success', false, 'error', 'ไม่สามารถใช้รหัสของสมาชิกที่สมัครหลังคุณได้');
  END IF;

  -- Anti-abuse 3: Enforce post-signup redeem window (0 = unlimited)
  IF v_window_days > 0 AND v_me_created_at IS NOT NULL AND now() > (v_me_created_at + make_interval(days => v_window_days)) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'สามารถใช้รหัสแนะนำเพื่อนได้ภายใน ' || v_window_days || ' วันหลังสมัครเท่านั้น'
    );
  END IF;

  -- Record referral
  INSERT INTO public.referrals (id, referrer_id, referred_id, code_used, bonus_days)
  VALUES ('ref_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), v_referrer_id, v_me, v_clean, v_bonus_days);

  UPDATE public.users SET referred_by = v_referrer_id WHERE id = v_me;

  -- Resolve a paid/trial package id to extend if user has no active expiring sub
  SELECT id INTO v_default_pkg_id
  FROM public.packages
  WHERE is_active = true AND (is_default = true OR slug = 'monthly')
  ORDER BY is_default DESC NULLS LAST, sort_order ASC
  LIMIT 1;

  -- Helper: extend active subscription for BOTH users (referred user + referrer)
  FOREACH v_referrer_id IN ARRAY ARRAY[v_me, v_referrer_id] LOOP
    SELECT * INTO v_sub
    FROM public.user_subscriptions
    WHERE user_id = v_referrer_id AND status = 'active'
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_sub.id IS NOT NULL THEN
      IF v_sub.expires_at IS NOT NULL THEN
        v_new_expiry := GREATEST(v_sub.expires_at, now()) + make_interval(days => v_bonus_days);
        UPDATE public.user_subscriptions
        SET expires_at = v_new_expiry
        WHERE id = v_sub.id;
      END IF;
    ELSIF v_default_pkg_id IS NOT NULL THEN
      INSERT INTO public.user_subscriptions (id, user_id, package_id, status, started_at, expires_at)
      VALUES (
        'sub_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12),
        v_referrer_id,
        v_default_pkg_id,
        'active',
        now(),
        now() + make_interval(days => v_bonus_days)
      );
    END IF;
  END LOOP;

  RETURN jsonb_build_object('success', true, 'bonus_days', v_bonus_days);
END;
$$;

GRANT EXECUTE ON FUNCTION public.apply_referral_code(text) TO authenticated;

-- 3. User Feedback / Support Messages
CREATE TABLE IF NOT EXISTS public.feedback_messages (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'bug' CHECK (category IN ('bug', 'feature', 'billing', 'other')),
  message text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  admin_reply text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_feedback_messages_created ON public.feedback_messages (created_at DESC);

ALTER TABLE public.feedback_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own feedback" ON public.feedback_messages;
CREATE POLICY "Users can insert own feedback"
  ON public.feedback_messages FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can read own feedback or admin reads all" ON public.feedback_messages;
CREATE POLICY "Users can read own feedback or admin reads all"
  ON public.feedback_messages FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'
  ));

DROP POLICY IF EXISTS "Admins can update feedback" ON public.feedback_messages;
CREATE POLICY "Admins can update feedback"
  ON public.feedback_messages FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'));
