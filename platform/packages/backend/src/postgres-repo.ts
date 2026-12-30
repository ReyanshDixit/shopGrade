import pg from "pg";
import type { Pool as PgPool, QueryResultRow } from "pg";
import type { AuditReport } from "@shopgrade/core";
import type {
  Annotation,
  Repository,
  ShareRecord,
  StoredAudit,
  UsageField,
  UsageRecord,
  Workspace,
} from "./repository";
import type { PlanId } from "./plans";

const { Pool } = pg;

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return new Date(0).toISOString();
}

function isoOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return iso(value);
}

interface WorkspaceRow extends QueryResultRow {
  id: string;
  name: string;
  plan: string;
  created_at: Date | string;
  billing_customer_id: string | null;
  stripe_subscription_id: string | null;
  white_label_name: string | null;
}

interface AuditRow extends QueryResultRow {
  id: string;
  workspace_id: string;
  report: AuditReport;
  label: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  share_token: string | null;
  shared_at: Date | string | null;
}

interface ShareRow extends QueryResultRow {
  token: string;
  audit_id: string;
  workspace_id: string;
  report: AuditReport;
  white_label_name: string | null;
  created_at: Date | string;
  expires_at: Date | string | null;
}

interface UsageRow extends QueryResultRow {
  workspace_id: string;
  period: string;
  audits: number;
  ai_reviews: number;
}

interface AnnotationRow extends QueryResultRow {
  id: string;
  workspace_id: string;
  audit_id: string;
  check_id: string | null;
  author: string;
  body: string;
  resolved: boolean;
  created_at: Date | string;
}

function mapWorkspace(row: WorkspaceRow): Workspace {
  const plan: PlanId = row.plan === "pro" || row.plan === "agency" ? row.plan : "free";
  return {
    id: row.id,
    name: row.name,
    plan,
    createdAt: iso(row.created_at),
    billingCustomerId: row.billing_customer_id,
    stripeSubscriptionId: row.stripe_subscription_id,
    whiteLabelName: row.white_label_name,
  };
}

function mapAudit(row: AuditRow): StoredAudit {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    report: row.report,
    label: row.label,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    shareToken: row.share_token,
    sharedAt: isoOrNull(row.shared_at),
  };
}

function mapShare(row: ShareRow): ShareRecord {
  return {
    token: row.token,
    auditId: row.audit_id,
    workspaceId: row.workspace_id,
    report: row.report,
    whiteLabelName: row.white_label_name,
    createdAt: iso(row.created_at),
    expiresAt: isoOrNull(row.expires_at),
  };
}

function mapUsage(row: UsageRow): UsageRecord {
  return {
    workspaceId: row.workspace_id,
    period: row.period,
    audits: Number(row.audits),
    aiReviews: Number(row.ai_reviews),
  };
}

function mapAnnotation(row: AnnotationRow): Annotation {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    auditId: row.audit_id,
    checkId: row.check_id,
    author: row.author,
    body: row.body,
    resolved: row.resolved,
    createdAt: iso(row.created_at),
  };
}

const SCHEMA = `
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
`;

/**
 * Postgres repository. Call init() once at boot: it is idempotent and creates
 * the small sg_* schema when missing. Suitable for Docker Compose, Railway,
 * Render or any managed Postgres.
 */
export class PostgresRepository implements Repository {
  private readonly pool: PgPool;

  constructor(connectionString: string, pool?: PgPool) {
    this.pool = pool ?? new Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
  }

  async init(): Promise<void> {
    await this.pool.query(SCHEMA);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async getWorkspace(id: string): Promise<Workspace | null> {
    const result = await this.pool.query<WorkspaceRow>("SELECT * FROM sg_workspaces WHERE id = $1", [id]);
    return result.rows[0] ? mapWorkspace(result.rows[0]) : null;
  }

  async createWorkspace(workspace: Workspace): Promise<Workspace> {
    const result = await this.pool.query<WorkspaceRow>(
      `INSERT INTO sg_workspaces (id, name, plan, billing_customer_id, stripe_subscription_id, white_label_name, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING
       RETURNING *`,
      [
        workspace.id,
        workspace.name,
        workspace.plan,
        workspace.billingCustomerId,
        workspace.stripeSubscriptionId,
        workspace.whiteLabelName,
        workspace.createdAt,
      ],
    );
    if (result.rows[0]) return mapWorkspace(result.rows[0]);
    const existing = await this.getWorkspace(workspace.id);
    if (!existing) throw new Error("Workspace could not be created.");
    return existing;
  }

  async updateWorkspace(
    id: string,
    patch: Partial<Omit<Workspace, "id" | "createdAt">>,
  ): Promise<Workspace | null> {
    const sets: string[] = [];
    const values: unknown[] = [];
    const columns: Array<[keyof typeof patch, string]> = [
      ["name", "name"],
      ["plan", "plan"],
      ["billingCustomerId", "billing_customer_id"],
      ["stripeSubscriptionId", "stripe_subscription_id"],
      ["whiteLabelName", "white_label_name"],
    ];
    for (const [key, column] of columns) {
      if (patch[key] !== undefined) {
        values.push(patch[key]);
        sets.push(`${column} = $${values.length}`);
      }
    }
    if (sets.length === 0) return this.getWorkspace(id);
    values.push(id);
    const result = await this.pool.query<WorkspaceRow>(
      `UPDATE sg_workspaces SET ${sets.join(", ")} WHERE id = $${values.length} RETURNING *`,
      values,
    );
    return result.rows[0] ? mapWorkspace(result.rows[0]) : null;
  }

  async findWorkspaceByCustomerId(customerId: string): Promise<Workspace | null> {
    const result = await this.pool.query<WorkspaceRow>("SELECT * FROM sg_workspaces WHERE billing_customer_id = $1 LIMIT 1", [
      customerId,
    ]);
    return result.rows[0] ? mapWorkspace(result.rows[0]) : null;
  }

  async upsertAudit(record: StoredAudit): Promise<StoredAudit> {
    const result = await this.pool.query<AuditRow>(
      `INSERT INTO sg_audits (workspace_id, id, report, label, share_token, shared_at, created_at, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8)
       ON CONFLICT (workspace_id, id) DO UPDATE SET
         report = EXCLUDED.report,
         label = COALESCE(EXCLUDED.label, sg_audits.label),
         updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [
        record.workspaceId,
        record.id,
        JSON.stringify(record.report),
        record.label,
        record.shareToken,
        record.sharedAt,
        record.createdAt,
        record.updatedAt,
      ],
    );
    return mapAudit(result.rows[0]!);
  }

  async getAudit(workspaceId: string, id: string): Promise<StoredAudit | null> {
    const result = await this.pool.query<AuditRow>("SELECT * FROM sg_audits WHERE workspace_id = $1 AND id = $2", [
      workspaceId,
      id,
    ]);
    return result.rows[0] ? mapAudit(result.rows[0]) : null;
  }

  async listAudits(workspaceId: string, limit: number): Promise<StoredAudit[]> {
    const result = await this.pool.query<AuditRow>(
      "SELECT * FROM sg_audits WHERE workspace_id = $1 ORDER BY updated_at DESC LIMIT $2",
      [workspaceId, limit],
    );
    return result.rows.map(mapAudit);
  }

  async deleteAudit(workspaceId: string, id: string): Promise<boolean> {
    await this.pool.query("DELETE FROM sg_shares WHERE workspace_id = $1 AND audit_id = $2", [workspaceId, id]);
    await this.pool.query("DELETE FROM sg_annotations WHERE workspace_id = $1 AND audit_id = $2", [workspaceId, id]);
    const result = await this.pool.query("DELETE FROM sg_audits WHERE workspace_id = $1 AND id = $2", [workspaceId, id]);
    return (result.rowCount ?? 0) > 0;
  }

  async countAudits(workspaceId: string): Promise<number> {
    const result = await this.pool.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM sg_audits WHERE workspace_id = $1", [
      workspaceId,
    ]);
    return Number(result.rows[0]?.count ?? 0);
  }

  async upsertShare(share: ShareRecord): Promise<ShareRecord> {
    const result = await this.pool.query<ShareRow>(
      `INSERT INTO sg_shares (token, audit_id, workspace_id, report, white_label_name, created_at, expires_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
       ON CONFLICT (token) DO UPDATE SET report = EXCLUDED.report, white_label_name = EXCLUDED.white_label_name
       RETURNING *`,
      [
        share.token,
        share.auditId,
        share.workspaceId,
        JSON.stringify(share.report),
        share.whiteLabelName,
        share.createdAt,
        share.expiresAt,
      ],
    );
    await this.pool.query("UPDATE sg_audits SET share_token = $1, shared_at = $2 WHERE workspace_id = $3 AND id = $4", [
      share.token,
      share.createdAt,
      share.workspaceId,
      share.auditId,
    ]);
    return mapShare(result.rows[0]!);
  }

  async getShare(token: string): Promise<ShareRecord | null> {
    const result = await this.pool.query<ShareRow>("SELECT * FROM sg_shares WHERE token = $1", [token]);
    return result.rows[0] ? mapShare(result.rows[0]) : null;
  }

  async deleteSharesForAudit(workspaceId: string, auditId: string): Promise<void> {
    await this.pool.query("DELETE FROM sg_shares WHERE workspace_id = $1 AND audit_id = $2", [workspaceId, auditId]);
  }

  async incrementUsage(workspaceId: string, period: string, field: UsageField, by = 1): Promise<UsageRecord> {
    const column = field === "audits" ? "audits" : "ai_reviews";
    const result = await this.pool.query<UsageRow>(
      `INSERT INTO sg_usage (workspace_id, period, ${column})
       VALUES ($1, $2, $3)
       ON CONFLICT (workspace_id, period) DO UPDATE SET ${column} = sg_usage.${column} + EXCLUDED.${column}
       RETURNING *`,
      [workspaceId, period, by],
    );
    return mapUsage(result.rows[0]!);
  }

  async getUsage(workspaceId: string, period: string): Promise<UsageRecord | null> {
    const result = await this.pool.query<UsageRow>("SELECT * FROM sg_usage WHERE workspace_id = $1 AND period = $2", [
      workspaceId,
      period,
    ]);
    return result.rows[0] ? mapUsage(result.rows[0]) : null;
  }

  async listAnnotations(workspaceId: string, auditId: string): Promise<Annotation[]> {
    const result = await this.pool.query<AnnotationRow>(
      "SELECT * FROM sg_annotations WHERE workspace_id = $1 AND audit_id = $2 ORDER BY created_at ASC",
      [workspaceId, auditId],
    );
    return result.rows.map(mapAnnotation);
  }

  async createAnnotation(annotation: Annotation): Promise<Annotation> {
    const result = await this.pool.query<AnnotationRow>(
      `INSERT INTO sg_annotations (id, workspace_id, audit_id, check_id, author, body, resolved, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        annotation.id,
        annotation.workspaceId,
        annotation.auditId,
        annotation.checkId,
        annotation.author,
        annotation.body,
        annotation.resolved,
        annotation.createdAt,
      ],
    );
    return mapAnnotation(result.rows[0]!);
  }

  async updateAnnotation(
    workspaceId: string,
    auditId: string,
    id: string,
    patch: Partial<Pick<Annotation, "body" | "resolved" | "checkId">>,
  ): Promise<Annotation | null> {
    const result = await this.pool.query<AnnotationRow>(
      `UPDATE sg_annotations SET
         body = COALESCE($4, body),
         resolved = COALESCE($5, resolved),
         check_id = COALESCE($6, check_id)
       WHERE workspace_id = $1 AND audit_id = $2 AND id = $3
       RETURNING *`,
      [workspaceId, auditId, id, patch.body ?? null, patch.resolved ?? null, patch.checkId ?? null],
    );
    return result.rows[0] ? mapAnnotation(result.rows[0]) : null;
  }

  async deleteAnnotation(workspaceId: string, auditId: string, id: string): Promise<boolean> {
    const result = await this.pool.query(
      "DELETE FROM sg_annotations WHERE workspace_id = $1 AND audit_id = $2 AND id = $3",
      [workspaceId, auditId, id],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
