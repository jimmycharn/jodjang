-- ============================================================================
-- Jodjang: เพิ่มสถานะบล็อกผู้ใช้ (is_blocked) ในตาราง public.users
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor
-- ============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN DEFAULT FALSE;
