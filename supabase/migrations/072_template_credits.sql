-- ============================================================
-- 072_template_credits.sql
--
-- Credit-based system for template messages:
--   - `accounts.message_credits` stores the account's balance.
--   - `credit_transactions` logs every top-up and template deduction.
--   - `deduct_template_credit` atomically enforces the >= 100 credit
--     minimum and deducts 1 credit per template send.
--   - `add_account_credits` atomically adds credits (admin top-up).
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS message_credits INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS credit_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('purchase', 'template_send', 'admin_topup')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_transactions_account_created
  ON credit_transactions(account_id, created_at DESC);

ALTER TABLE credit_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS credit_transactions_select ON credit_transactions;
CREATE POLICY credit_transactions_select ON credit_transactions
  FOR SELECT
  USING (
    account_id IN (
      SELECT account_id FROM account_members WHERE user_id = auth.uid()
    )
  );

CREATE OR REPLACE FUNCTION deduct_template_credit(
  p_account_id UUID,
  p_cost INTEGER DEFAULT 1,
  p_min_balance INTEGER DEFAULT 100,
  p_note TEXT DEFAULT NULL
)
RETURNS TABLE(allowed BOOLEAN, balance INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance INTEGER;
  v_current INTEGER;
BEGIN
  UPDATE accounts
  SET message_credits = message_credits - p_cost
  WHERE id = p_account_id
    AND message_credits >= p_min_balance
    AND message_credits >= p_cost
  RETURNING message_credits INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    SELECT COALESCE(message_credits, 0) INTO v_current
    FROM accounts
    WHERE id = p_account_id;
    RETURN QUERY SELECT FALSE, COALESCE(v_current, 0);
    RETURN;
  END IF;

  INSERT INTO credit_transactions (account_id, amount, balance_after, kind, note)
  VALUES (p_account_id, -p_cost, v_new_balance, 'template_send', p_note);

  RETURN QUERY SELECT TRUE, v_new_balance;
END;
$$;

CREATE OR REPLACE FUNCTION add_account_credits(
  p_account_id UUID,
  p_user_id UUID,
  p_amount INTEGER,
  p_kind TEXT DEFAULT 'admin_topup',
  p_note TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance INTEGER;
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Credit amount must be positive';
  END IF;

  UPDATE accounts
  SET message_credits = message_credits + p_amount
  WHERE id = p_account_id
  RETURNING message_credits INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    RAISE EXCEPTION 'Account not found';
  END IF;

  INSERT INTO credit_transactions (account_id, user_id, amount, balance_after, kind, note)
  VALUES (p_account_id, p_user_id, p_amount, v_new_balance, p_kind, p_note);

  RETURN v_new_balance;
END;
$$;

