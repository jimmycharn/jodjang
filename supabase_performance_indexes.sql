-- =========================================================================
-- Jodjang Performance Indexes (Supabase Free Tier Optimization)
-- Run once in Supabase SQL Editor — safe and idempotent (IF NOT EXISTS)
-- =========================================================================

-- Speeds up per-user transaction loading & monthly filtering (1,000+ users)
CREATE INDEX IF NOT EXISTS idx_transactions_user_date
  ON public.transactions (user_id, date DESC, id DESC);

-- Speeds up Admin AI cost log queries (last 180 days)
CREATE INDEX IF NOT EXISTS idx_ai_logs_created_at
  ON public.ai_logs (created_at DESC);

-- Speeds up per-user active subscription lookups
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_status
  ON public.user_subscriptions (user_id, status);
