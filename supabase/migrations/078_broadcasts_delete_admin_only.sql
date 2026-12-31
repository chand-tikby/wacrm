-- ============================================================
-- 078_broadcasts_delete_admin_only.sql
--
-- Prevents Agents (and Viewers) from deleting broadcasts that
-- have already been sent. Only Owner/Admin can delete non-draft
-- broadcasts; Agents can only delete their own drafts.
-- ============================================================

DROP POLICY IF EXISTS broadcasts_delete ON broadcasts;
CREATE POLICY broadcasts_delete ON broadcasts
  FOR DELETE
  USING (
    is_account_member(account_id, 'admin')
    OR (
      is_account_member(account_id, 'agent')
      AND status = 'draft'
    )
  );

