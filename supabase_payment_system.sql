-- ============================================================================
-- Jodjang: Admin Bank/PromptPay Accounts + SlipOK Package Payment Verification
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. ตารางบัญชีรับเงินของ Admin (PromptPay & บัญชีธนาคาร)
CREATE TABLE IF NOT EXISTS public.admin_bank_accounts (
  id TEXT PRIMARY KEY,
  bank_name TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_no TEXT NOT NULL,
  account_type TEXT NOT NULL DEFAULT 'promptpay' CHECK (account_type IN ('promptpay', 'bank')),
  is_active BOOLEAN DEFAULT TRUE,
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. ตารางคำขอชำระเงินแพ็คเกจ + ผลตรวจจาก SlipOK
CREATE TABLE IF NOT EXISTS public.payment_requests (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  package_id TEXT NOT NULL REFERENCES public.packages(id),
  bank_account_id TEXT REFERENCES public.admin_bank_accounts(id) ON DELETE SET NULL,
  amount NUMERIC NOT NULL,
  trans_ref TEXT,
  sender_name TEXT,
  receiver_name TEXT,
  slip_data JSONB,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. ตารางเก็บ trans_ref สลิปที่ใช้แล้ว (ป้องกันการใช้สลิปซ้ำ)
CREATE TABLE IF NOT EXISTS public.used_slips (
  trans_ref TEXT PRIMARY KEY,
  payment_request_id TEXT REFERENCES public.payment_requests(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  amount NUMERIC NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_requests_user_id ON public.payment_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_requests_status ON public.payment_requests(status);
CREATE INDEX IF NOT EXISTS idx_used_slips_user_id ON public.used_slips(user_id);

-- 4. เปิด RLS และสร้าง Policy
ALTER TABLE public.admin_bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.used_slips ENABLE ROW LEVEL SECURITY;

-- admin_bank_accounts: สมาชิกดูเฉพาะบัญชีที่เปิดใช้งานได้, admin จัดการได้ทั้งหมด
DROP POLICY IF EXISTS "admin_bank_accounts_read_active" ON public.admin_bank_accounts;
DROP POLICY IF EXISTS "admin_bank_accounts_admin_all" ON public.admin_bank_accounts;

CREATE POLICY "admin_bank_accounts_read_active" ON public.admin_bank_accounts
  FOR SELECT USING (is_active = TRUE OR public.is_admin());

CREATE POLICY "admin_bank_accounts_admin_all" ON public.admin_bank_accounts
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- payment_requests: เจ้าของดู/สร้างของตัวเองได้, admin จัดการได้ทั้งหมด
DROP POLICY IF EXISTS "payment_requests_select_own_or_admin" ON public.payment_requests;
DROP POLICY IF EXISTS "payment_requests_insert_own" ON public.payment_requests;
DROP POLICY IF EXISTS "payment_requests_admin_all" ON public.payment_requests;

CREATE POLICY "payment_requests_select_own_or_admin" ON public.payment_requests
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "payment_requests_insert_own" ON public.payment_requests
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "payment_requests_admin_all" ON public.payment_requests
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- used_slips: เจ้าของดูของตัวเองได้, admin จัดการได้ทั้งหมด (API ฝั่ง server ใช้ service_role)
DROP POLICY IF EXISTS "used_slips_select_own_or_admin" ON public.used_slips;
DROP POLICY IF EXISTS "used_slips_admin_all" ON public.used_slips;

CREATE POLICY "used_slips_select_own_or_admin" ON public.used_slips
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "used_slips_admin_all" ON public.used_slips
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
