-- ============================================================
-- 071_flow_interactive_and_template.sql
--
-- Extends Flows with:
--   1. `interactive_reply` on `flows.trigger_type` CHECK constraint
--   2. `send_template` on `flow_nodes.node_type` CHECK constraint
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE flows
  DROP CONSTRAINT IF EXISTS flows_trigger_type_check;

ALTER TABLE flows
  ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword',
    'first_inbound_message',
    'interactive_reply',
    'manual'
  ));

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
    'handoff',
    'http_fetch',
    'end'
  ));

