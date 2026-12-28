-- ============================================================
-- 073_flow_create_deal.sql
--
-- Extends `flow_nodes.node_type` CHECK constraint to include
-- `create_deal` so Flows can automatically create or update
-- Pipeline deals (e.g. booking a callback / preview slot).
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE flow_nodes
  DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;

ALTER TABLE flow_nodes
  ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start',
    'send_buttons',
    'send_list',
    'send_message',
    'send_media',
    'send_template',
    'collect_input',
    'condition',
    'set_tag',
    'create_deal',
    'handoff',
    'http_fetch',
    'end'
  ));

