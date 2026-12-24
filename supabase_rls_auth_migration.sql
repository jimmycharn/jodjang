-- ============================================================================
-- Jodjang: Supabase Auth + Strict RLS Migration (auth.uid() = user_id)
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor (รันซ้ำได้อย่างปลอดภัย)
-- ============================================================================

-- 1. เตรียมตาราง public.users ให้รองรับ Supabase Auth
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'user';
ALTER TABLE public.users ALTER COLUMN password_hash DROP NOT NULL;

-- 2. Helper functions (SECURITY DEFINER เพื่อไม่ให้เกิด infinite recursion ใน RLS)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id = auth.uid()
      AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.users
  WHERE id = auth.uid();
$$;

-- 3. เปิด RLS ทุกตาราง
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;

-- 4. ลบ Policy เก่าที่เปิดกว้าง (USING (true)) ทั้งหมดออก
DROP POLICY IF EXISTS "Allow public signup" ON public.users;
DROP POLICY IF EXISTS "Users can view own data" ON public.users;
DROP POLICY IF EXISTS "Users can update own data" ON public.users;
DROP POLICY IF EXISTS "users_select_own_or_admin" ON public.users;
DROP POLICY IF EXISTS "users_insert_own" ON public.users;
DROP POLICY IF EXISTS "users_update_own_or_admin" ON public.users;

DROP POLICY IF EXISTS "Users can view own transactions" ON public.transactions;
DROP POLICY IF EXISTS "Users can insert own transactions" ON public.transactions;
DROP POLICY IF EXISTS "Users can update own transactions" ON public.transactions;
DROP POLICY IF EXISTS "Users can delete own transactions" ON public.transactions;
DROP POLICY IF EXISTS "transactions_own_or_admin" ON public.transactions;

DROP POLICY IF EXISTS "Users can view own categories" ON public.categories;
DROP POLICY IF EXISTS "Users can insert own categories" ON public.categories;
DROP POLICY IF EXISTS "Users can update own categories" ON public.categories;
DROP POLICY IF EXISTS "Users can delete own categories" ON public.categories;
DROP POLICY IF EXISTS "categories_own_or_admin" ON public.categories;

DROP POLICY IF EXISTS "Users can view own wallets" ON public.wallets;
DROP POLICY IF EXISTS "Users can insert own wallets" ON public.wallets;
DROP POLICY IF EXISTS "Users can update own wallets" ON public.wallets;
DROP POLICY IF EXISTS "Users can delete own wallets" ON public.wallets;
DROP POLICY IF EXISTS "wallets_own_or_admin" ON public.wallets;

DROP POLICY IF EXISTS "Users can view own goals" ON public.savings_goals;
DROP POLICY IF EXISTS "Users can insert own goals" ON public.savings_goals;
DROP POLICY IF EXISTS "Users can update own goals" ON public.savings_goals;
DROP POLICY IF EXISTS "Users can delete own goals" ON public.savings_goals;
DROP POLICY IF EXISTS "savings_goals_own_or_admin" ON public.savings_goals;

DROP POLICY IF EXISTS "Users can view own settings" ON public.settings;
DROP POLICY IF EXISTS "Users can insert own settings" ON public.settings;
DROP POLICY IF EXISTS "Users can update own settings" ON public.settings;
DROP POLICY IF EXISTS "Users can delete own settings" ON public.settings;
DROP POLICY IF EXISTS "settings_own_or_admin" ON public.settings;

DROP POLICY IF EXISTS "packages_public_read" ON public.packages;
DROP POLICY IF EXISTS "packages_admin_write" ON public.packages;

DROP POLICY IF EXISTS "user_subscriptions_select_own_or_admin" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_subscriptions_insert_own_or_admin" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_subscriptions_update_own_or_admin" ON public.user_subscriptions;
DROP POLICY IF EXISTS "user_subscriptions_delete_admin" ON public.user_subscriptions;

-- 5. สร้าง Policy ใหม่ที่เข้มงวดตาม auth.uid()

-- 5.1 users: ดู/แก้ได้เฉพาะของตัวเอง (ห้ามแก้ role ตัวเอง) หรือ admin
CREATE POLICY "users_select_own_or_admin" ON public.users
  FOR SELECT USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "users_insert_own" ON public.users
  FOR INSERT WITH CHECK (auth.uid() = id AND COALESCE(role, 'user') = 'user');

CREATE POLICY "users_update_own_or_admin" ON public.users
  FOR UPDATE
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (
    (auth.uid() = id AND role IS NOT DISTINCT FROM public.get_my_role())
    OR public.is_admin()
  );

-- 5.2 transactions: เจ้าของหรือ admin เท่านั้น
CREATE POLICY "transactions_own_or_admin" ON public.transactions
  FOR ALL
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- 5.3 categories: เจ้าของหรือ admin เท่านั้น
CREATE POLICY "categories_own_or_admin" ON public.categories
  FOR ALL
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- 5.4 wallets: เจ้าของหรือ admin เท่านั้น
CREATE POLICY "wallets_own_or_admin" ON public.wallets
  FOR ALL
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- 5.5 savings_goals: เจ้าของหรือ admin เท่านั้น
CREATE POLICY "savings_goals_own_or_admin" ON public.savings_goals
  FOR ALL
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- 5.6 settings: เจ้าของหรือ admin เท่านั้น
CREATE POLICY "settings_own_or_admin" ON public.settings
  FOR ALL
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- 5.7 packages: อ่านได้ทั่วไป (ใช้กับหน้าแพ็คเกจ และ cron keep-alive), แก้ไขได้เฉพาะ admin
CREATE POLICY "packages_public_read" ON public.packages
  FOR SELECT USING (true);

CREATE POLICY "packages_admin_write" ON public.packages
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 5.8 user_subscriptions: เจ้าของดู/สมัคร/ยกเลิกของตัวเองได้, admin จัดการได้ทั้งหมด
CREATE POLICY "user_subscriptions_select_own_or_admin" ON public.user_subscriptions
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "user_subscriptions_insert_own_or_admin" ON public.user_subscriptions
  FOR INSERT WITH CHECK (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "user_subscriptions_update_own_or_admin" ON public.user_subscriptions
  FOR UPDATE
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "user_subscriptions_delete_admin" ON public.user_subscriptions
  FOR DELETE USING (public.is_admin());
