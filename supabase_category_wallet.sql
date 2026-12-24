-- ============================================================================
-- Jodjang: ผูกหมวดหมู่กับกระเป๋าเงิน (wallet_id บนตาราง categories)
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor
-- หมายเหตุ: หมวดหมู่เดิมจะมี wallet_id = NULL (ใช้ร่วมกันทุกกระเป๋า)
-- ============================================================================

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS wallet_id TEXT;

CREATE INDEX IF NOT EXISTS idx_categories_wallet_id
  ON public.categories(wallet_id);
