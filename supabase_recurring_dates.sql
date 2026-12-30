-- =========================================================================
-- Jodjang — Recurring Transactions Start & End Dates
-- Columns: recurring_transactions.start_date, recurring_transactions.end_date
-- Safe & idempotent — run once in Supabase SQL Editor
-- =========================================================================

ALTER TABLE public.recurring_transactions
  ADD COLUMN IF NOT EXISTS start_date date,
  ADD COLUMN IF NOT EXISTS end_date date;
