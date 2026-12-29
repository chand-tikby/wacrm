-- ============================================================
-- 076_contact_notes_deal_id.sql
--
-- Associates call/discussion notes created from a Follow-up deal
-- card with that specific deal (`deal_id`), so each follow-up
-- card maintains its own separate call history instead of mixing
-- logs from other templates/deals for the same contact.
-- ============================================================

ALTER TABLE contact_notes
  ADD COLUMN IF NOT EXISTS deal_id UUID REFERENCES deals(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_contact_notes_deal_id
  ON contact_notes(deal_id);

