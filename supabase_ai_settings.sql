-- ============================================================================
-- Jodjang: AI Provider Settings & Performance Logs (Gemini / Groq / Jev AI)
-- รันไฟล์นี้ใน Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. ตารางตั้งค่าระบบส่วนกลาง (เช่น ai_provider)
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO public.app_settings (key, value)
VALUES ('ai_provider', 'gemini_groq')
ON CONFLICT (key) DO NOTHING;

-- 2. ตารางเก็บ log ประสิทธิภาพ AI เพื่อเปรียบเทียบความเร็ว/ความแม่นยำ และค่าใช้จ่ายรายคน
CREATE TABLE IF NOT EXISTS public.ai_logs (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  input_text TEXT,
  result JSONB,
  latency_ms INTEGER,
  confidence NUMERIC,
  input_tokens INTEGER,
  cost_usd NUMERIC DEFAULT 0,
  success BOOLEAN DEFAULT TRUE,
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- เพิ่มคอลัมน์กรณีที่เคยสร้างตาราง ai_logs ไว้ก่อนหน้านี้แล้ว
ALTER TABLE public.ai_logs ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.ai_logs ADD COLUMN IF NOT EXISTS input_tokens INTEGER;
ALTER TABLE public.ai_logs ADD COLUMN IF NOT EXISTS cost_usd NUMERIC DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_ai_logs_created_at ON public.ai_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_logs_provider ON public.ai_logs(provider);
CREATE INDEX IF NOT EXISTS idx_ai_logs_user_id ON public.ai_logs(user_id);

-- 3. เปิด RLS
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_settings_public_read" ON public.app_settings;
DROP POLICY IF EXISTS "app_settings_admin_all" ON public.app_settings;
CREATE POLICY "app_settings_public_read" ON public.app_settings
  FOR SELECT USING (true);
CREATE POLICY "app_settings_admin_all" ON public.app_settings
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "ai_logs_admin_all" ON public.ai_logs;
CREATE POLICY "ai_logs_admin_all" ON public.ai_logs
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
