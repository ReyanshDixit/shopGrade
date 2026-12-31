-- Baseline ShopGrade schema.
-- Every statement is idempotent so databases created by the previous inline
-- bootstrap (CREATE TABLE IF NOT EXISTS at boot) can adopt the migration ledger
-- without losing or recreating data.
CREATE TABLE IF NOT EXISTS sg_workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  billing_customer_id TEXT,
  stripe_subscription_id TEXT,
  white_label_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sg_workspaces_customer_idx ON sg_workspaces (billing_customer_id);

CREATE TABLE IF NOT EXISTS sg_audits (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  report JSONB NOT NULL,
  label TEXT,
  share_token TEXT,
  shared_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX IF NOT EXISTS sg_audits_workspace_updated_idx ON sg_audits (workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS sg_shares (
  token TEXT PRIMARY KEY,
  audit_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  report JSONB NOT NULL,
  white_label_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS sg_shares_workspace_audit_idx ON sg_shares (workspace_id, audit_id);

CREATE TABLE IF NOT EXISTS sg_usage (
  workspace_id TEXT NOT NULL,
  period TEXT NOT NULL,
  audits INTEGER NOT NULL DEFAULT 0,
  ai_reviews INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, period)
);

CREATE TABLE IF NOT EXISTS sg_annotations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  audit_id TEXT NOT NULL,
  check_id TEXT,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  resolved BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sg_annotations_workspace_audit_idx ON sg_annotations (workspace_id, audit_id, created_at);
