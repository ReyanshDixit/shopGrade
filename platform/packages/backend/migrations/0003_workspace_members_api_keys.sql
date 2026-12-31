-- Workspace membership, pending invites and workspace-scoped API keys.
-- API keys store only the SHA-256 hash of the raw `sgk_` credential.
CREATE TABLE IF NOT EXISTS sg_workspace_members (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES sg_workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  name TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sg_workspace_members_email_idx ON sg_workspace_members (workspace_id, lower(email));
CREATE INDEX IF NOT EXISTS sg_workspace_members_workspace_idx ON sg_workspace_members (workspace_id, created_at);

-- Pending invitations are tracked separately from active members so a future
-- invite-email flow can promote them without inflating seat usage.
CREATE TABLE IF NOT EXISTS sg_workspace_invites (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES sg_workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  invited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS sg_workspace_invites_workspace_idx ON sg_workspace_invites (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sg_workspace_api_keys (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES sg_workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes TEXT[] NOT NULL DEFAULT ARRAY['read', 'write']::TEXT[],
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS sg_workspace_api_keys_workspace_idx ON sg_workspace_api_keys (workspace_id, created_at DESC);
