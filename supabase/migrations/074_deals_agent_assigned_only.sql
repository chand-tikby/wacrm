-- ============================================================
-- 074_deals_agent_assigned_only.sql
--
-- Restricts deal visibility and updates for non-admin members:
--   - Owner / Admin: full visibility and management of all
--     deals in the account.
--   - Viewer: read-only visibility of all deals (cannot insert/update/delete).
--   - Agent: only see and manage deals where `assigned_to` matches
--     their `profiles.id` (`user_id = auth.uid()`).
--
-- Idempotent — safe to re-run.
-- ============================================================

DROP POLICY IF EXISTS deals_select ON deals;
CREATE POLICY deals_select ON deals
  FOR SELECT
  USING (
    is_account_member(account_id)
    AND (
      is_account_member(account_id, 'admin')
      OR NOT is_account_member(account_id, 'agent')
      OR EXISTS (
        SELECT 1 FROM profiles p
        WHERE p.id = deals.assigned_to AND p.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS deals_update ON deals;
CREATE POLICY deals_update ON deals
  FOR UPDATE
  USING (
    is_account_member(account_id, 'admin')
    OR (
      is_account_member(account_id, 'agent')
      AND EXISTS (
        SELECT 1 FROM profiles p
        WHERE p.id = deals.assigned_to AND p.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS deals_delete ON deals;
CREATE POLICY deals_delete ON deals
  FOR DELETE
  USING (
    is_account_member(account_id, 'admin')
    OR (
      is_account_member(account_id, 'agent')
      AND EXISTS (
        SELECT 1 FROM profiles p
        WHERE p.id = deals.assigned_to AND p.user_id = auth.uid()
      )
    )
  );

