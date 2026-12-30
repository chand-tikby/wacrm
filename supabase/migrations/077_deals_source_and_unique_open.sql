-- ============================================================
-- 077_deals_source_and_unique_open.sql
--
-- Links Follow-up deals explicitly to their source template and
-- broadcast, adds a `has_new_response` attention flag for repeat
-- taps, and enforces at most ONE open follow-up per
-- (account_id, contact_id, source_template).
-- ============================================================

ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS source_template TEXT,
  ADD COLUMN IF NOT EXISTS source_broadcast_id UUID REFERENCES broadcasts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS has_new_response BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_deals_source_template
  ON deals(account_id, contact_id, source_template);

-- Best-effort backfill of source_template from legacy "(template_name)" titles
-- only when no duplicate open deal already exists for the same contact+template.
WITH candidates AS (
  SELECT
    id,
    account_id,
    contact_id,
    substring(title FROM '\(([a-zA-Z0-9_.-]+)\)$') AS inferred_tpl,
    ROW_NUMBER() OVER (
      PARTITION BY account_id, contact_id, substring(title FROM '\(([a-zA-Z0-9_.-]+)\)$')
      ORDER BY created_at DESC
    ) AS rn
  FROM deals
  WHERE source_template IS NULL
    AND status = 'open'
    AND contact_id IS NOT NULL
    AND title ~ '\([a-zA-Z0-9_.-]+\)$'
)
UPDATE deals d
SET source_template = c.inferred_tpl
FROM candidates c
WHERE d.id = c.id
  AND c.rn = 1
  AND c.inferred_tpl IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_deals_open_contact_template
  ON deals(account_id, contact_id, source_template)
  WHERE status = 'open' AND contact_id IS NOT NULL AND source_template IS NOT NULL;

