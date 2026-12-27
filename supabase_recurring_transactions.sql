-- ============================================================================
-- Jodjang: Recurring Transactions (รายการประจำรายเดือน)
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.recurring_transactions (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  amount DECIMAL(12,2) NOT NULL,
  category_id TEXT,
  wallet_id TEXT,
  day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  note TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  last_generated_month TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- สำหรับตารางที่สร้างไว้แล้วก่อนหน้านี้: เพิ่มคอลัมน์ note
ALTER TABLE public.recurring_transactions
  ADD COLUMN IF NOT EXISTS note TEXT;

CREATE INDEX IF NOT EXISTS idx_recurring_transactions_user_id
  ON public.recurring_transactions(user_id);

ALTER TABLE public.recurring_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "recurring_transactions_own_or_admin" ON public.recurring_transactions;

CREATE POLICY "recurring_transactions_own_or_admin" ON public.recurring_transactions
  FOR ALL
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());
