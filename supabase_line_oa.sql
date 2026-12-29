-- =========================================================================
-- Jodjang Phase 2 — LINE OA Bot Integration
-- Columns: users.line_user_id, users.line_default_wallet_id, users.line_linked_at
--          transactions.source
-- Table:   line_link_codes (one-time 6-digit codes for linking LINE account)
-- Safe & idempotent — run once in Supabase SQL Editor
-- =========================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS line_user_id text,
  ADD COLUMN IF NOT EXISTS line_default_wallet_id text,
  ADD COLUMN IF NOT EXISTS line_linked_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_line_user_id
  ON public.users (line_user_id)
  WHERE line_user_id IS NOT NULL;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS source text DEFAULT 'app';

CREATE TABLE IF NOT EXISTS public.line_link_codes (
  code text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_line_link_codes_user ON public.line_link_codes (user_id);

ALTER TABLE public.line_link_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own line_link_codes" ON public.line_link_codes;
CREATE POLICY "Users manage own line_link_codes"
  ON public.line_link_codes FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
