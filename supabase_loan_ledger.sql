-- ============================================================================
-- Jodjang Mini-App: Personal Loan & Receivable Ledger (Phase 1)
-- Extends public.debts with interest tracking and per-debt payment history
-- Safe & idempotent — run once in Supabase SQL Editor
-- ============================================================================

ALTER TABLE public.debts
  ADD COLUMN IF NOT EXISTS category_id TEXT,
  ADD COLUMN IF NOT EXISTS interest_mode TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS interest_rate DECIMAL(8,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_months INTEGER,
  ADD COLUMN IF NOT EXISTS interest_paid DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS initial_tx_id TEXT,
  ADD COLUMN IF NOT EXISTS payments JSONB NOT NULL DEFAULT '[]'::jsonb;
