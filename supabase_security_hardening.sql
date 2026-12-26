-- ============================================================================
-- Jodjang: Security Hardening for user_subscriptions RLS
-- ป้องกันผู้ใช้ทั่วไป INSERT/UPDATE แพ็คเกจตัวเองผ่าน Browser Console
-- การเปลี่ยนแพ็คเกจฟรีทำผ่าน /api/switch-package และแพ็คเกจเสียเงินทำผ่าน /api/verify-slip
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor (รันซ้ำได้อย่างปลอดภัย)
-- ============================================================================

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_subscriptions_insert_own_or_admin" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_subscriptions_update_own_or_admin" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_subscriptions_insert_admin_only" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_subscriptions_update_admin_only" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_subscriptions_delete_admin" ON public.user_subscriptions;

-- ผู้ใช้ทั่วไปอ่าน (SELECT) ของตัวเองได้เท่านั้น
DROP POLICY IF EXISTS "user_subscriptions_select_own_or_admin" ON public.user_subscriptions;
CREATE POLICY "user_subscriptions_select_own_or_admin" ON public.user_subscriptions
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

-- เฉพาะ Admin (หรือ Server API ที่ใช้ Service Role Key) เท่านั้นที่เพิ่ม/แก้ไข/ลบได้
CREATE POLICY "user_subscriptions_insert_admin_only" ON public.user_subscriptions
  FOR INSERT WITH CHECK (public.is_admin());

CREATE POLICY "user_subscriptions_update_admin_only" ON public.user_subscriptions
  FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "user_subscriptions_delete_admin" ON public.user_subscriptions
  FOR DELETE USING (public.is_admin());

-- เปิด Realtime ให้ตาราง packages เพื่อให้หน้าเลือกแพ็คเกจสมาชิกอัปเดตทันทีเมื่อ Admin ซ่อน/แสดง/สลับลำดับ
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'packages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.packages;
  END IF;
END $$;
