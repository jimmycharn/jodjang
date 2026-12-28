-- ============================================================================
-- Jodjang Group 2 Features:
-- 1. public.debts (ระบบยืม-คืน / ลูกหนี้-เจ้าหนี้)
-- 2. public.installments (ระบบผ่อนชำระ & บัตรเครดิต)
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor (ปลอดภัยกับข้อมูลเดิม 100%)
-- ============================================================================

-- 1. Debts / IOU Tracker
CREATE TABLE IF NOT EXISTS public.debts (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('lent', 'borrowed')),
  person_name TEXT NOT NULL,
  total_amount DECIMAL(12,2) NOT NULL,
  paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  due_date TEXT,
  wallet_id TEXT,
  category_id TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.debts ADD COLUMN IF NOT EXISTS category_id TEXT;

CREATE INDEX IF NOT EXISTS idx_debts_user_id ON public.debts(user_id);

ALTER TABLE public.debts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "debts_own_or_admin" ON public.debts;
CREATE POLICY "debts_own_or_admin" ON public.debts
  FOR ALL
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- 2. Installments & Credit Card Tracker
CREATE TABLE IF NOT EXISTS public.installments (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  card_name TEXT,
  total_amount DECIMAL(12,2) NOT NULL,
  total_months INTEGER NOT NULL CHECK (total_months >= 1),
  paid_months INTEGER NOT NULL DEFAULT 0 CHECK (paid_months >= 0),
  monthly_amount DECIMAL(12,2) NOT NULL,
  due_day INTEGER NOT NULL DEFAULT 1 CHECK (due_day BETWEEN 1 AND 31),
  wallet_id TEXT,
  category_id TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_installments_user_id ON public.installments(user_id);

ALTER TABLE public.installments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "installments_own_or_admin" ON public.installments;
CREATE POLICY "installments_own_or_admin" ON public.installments
  FOR ALL
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());
