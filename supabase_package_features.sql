-- ============================================================================
-- Jodjang: แพ็คเกจเริ่มต้น (is_default) + ฟีเจอร์อ่านสลิป AI (slip_reader)
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. เพิ่มคอลัมน์ is_default เพื่อกำหนดแพ็คเกจเริ่มต้นสำหรับสมาชิกใหม่
ALTER TABLE public.packages
  ADD COLUMN IF NOT EXISTS is_default BOOLEAN DEFAULT FALSE;

-- ตั้งค่าแพ็คเกจ 'free' เป็นค่าเริ่มต้นหากยังไม่มีแพ็คเกจใดเป็น default
UPDATE public.packages
SET is_default = TRUE
WHERE slug = 'free'
  AND NOT EXISTS (SELECT 1 FROM public.packages WHERE is_default = TRUE);

-- 2. อัปเดตฟีเจอร์ slip_reader ให้แพ็คเกจเดิม (ฟรี = false, แพ็คเกจเสียเงิน = true)
UPDATE public.packages
SET features = COALESCE(features, '{}'::jsonb) || jsonb_build_object('slip_reader', (slug <> 'free'))
WHERE NOT (COALESCE(features, '{}'::jsonb) ? 'slip_reader');
