-- Billing webhook idempotency ledger.
-- A row is claimed with status='processing' before applying plan changes and
-- marked 'processed' (or 'ignored' when no matching workspace exists). Failed
-- attempts release the claim so the provider retry can apply the event.
CREATE TABLE IF NOT EXISTS sg_billing_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  workspace_id TEXT,
  plan TEXT,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'processed', 'ignored')),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  PRIMARY KEY (provider, event_id)
);
CREATE INDEX IF NOT EXISTS sg_billing_events_workspace_idx ON sg_billing_events (workspace_id, received_at DESC);
