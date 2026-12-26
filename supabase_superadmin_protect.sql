-- ============================================================================
-- Jodjang: SuperAdmin Protection Trigger (yuttasakk@gmail.com)
-- ป้องกันไม่ให้ Admin คนอื่น หรือผู้ใช้ผ่านแอป/API ลบ บล็อก หรือเปลี่ยน role ของ yuttasakk@gmail.com ได้
-- ยกเว้นการแก้ไขโดยตรงผ่าน Supabase SQL Editor / Dashboard (role = postgres)
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor (รันซ้ำได้อย่างปลอดภัย)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.protect_superadmin_user()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  is_app_caller BOOLEAN := (auth.uid() IS NOT NULL OR current_setting('role', true) = 'authenticated');
BEGIN
  IF LOWER(COALESCE(OLD.email, '')) = 'yuttasakk@gmail.com' AND is_app_caller THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Cannot delete protected SuperAdmin account';
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF NEW.role IS DISTINCT FROM OLD.role
         OR COALESCE(NEW.is_blocked, FALSE) = TRUE
         OR LOWER(COALESCE(NEW.email, '')) <> 'yuttasakk@gmail.com' THEN
        RAISE EXCEPTION 'Cannot modify role, email, or block status of protected SuperAdmin account';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_superadmin_user ON public.users;
CREATE TRIGGER trg_protect_superadmin_user
  BEFORE UPDATE OR DELETE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_superadmin_user();
