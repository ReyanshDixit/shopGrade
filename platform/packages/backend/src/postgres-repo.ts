import pg from "pg";
import type { Pool as PgPool, QueryResultRow } from "pg";
import type { AuditReport } from "@shopgrade/core";
import { runMigrations } from "./migrations";
import {
  DuplicateMemberError,
  API_KEY_SCOPES,
  type Annotation,
  type ApiKeyScope,
  type BillingEventClaim,
  type BillingEventCompletion,
  type BillingEventRecord,
  type BillingEventStatus,
  type MemberRole,
  type Repository,
  type ShareRecord,
  type StoredAudit,
  type UsageField,
  type UsageRecord,
  type Workspace,
  type WorkspaceApiKey,
  type WorkspaceMember,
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

interface BillingEventRow extends QueryResultRow {
  provider: string;
  event_id: string;
  event_type: string;
  workspace_id: string | null;
  plan: string | null;
  status: string;
  received_at: Date | string;
  processed_at: Date | string | null;
}

interface MemberRow extends QueryResultRow {
  id: string;
  workspace_id: string;
  email: string;
  name: string | null;
  role: string;
  created_at: Date | string;
}

interface ApiKeyRow extends QueryResultRow {
  id: string;
  workspace_id: string;
  name: string;
  prefix: string;
  key_hash: string;
  scopes: string[] | null;
  created_by: string | null;
  created_at: Date | string;
  last_used_at: Date | string | null;
  revoked_at: Date | string | null;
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

function mapBillingEvent(row: BillingEventRow): BillingEventRecord {
  const status: BillingEventStatus =
    row.status === "processed" || row.status === "ignored" ? row.status : "processing";
  return {
    provider: row.provider,
    eventId: row.event_id,
    eventType: row.event_type,
    workspaceId: row.workspace_id,
    plan: row.plan,
    status,
    receivedAt: iso(row.received_at),
    processedAt: isoOrNull(row.processed_at),
  };
}

function mapRole(value: string): MemberRole {
  return value === "owner" || value === "admin" ? value : "member";
}

function mapMember(row: MemberRow): WorkspaceMember {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    email: row.email,
    name: row.name,
    role: mapRole(row.role),
    createdAt: iso(row.created_at),
  };
}

function mapApiKey(row: ApiKeyRow): WorkspaceApiKey {
  const scopes = Array.isArray(row.scopes)
    ? row.scopes.filter((scope): scope is ApiKeyScope => (API_KEY_SCOPES as readonly string[]).includes(scope))
    : [];
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    prefix: row.prefix,
    keyHash: row.key_hash,
    scopes,
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
    lastUsedAt: isoOrNull(row.last_used_at),
    revokedAt: isoOrNull(row.revoked_at),
  };
}

/**
 * Postgres repository. Call init() once at boot: it runs the versioned SQL
 * migrations in `packages/backend/migrations` under an advisory lock and
 * records applied versions in `sg_schema_migrations`. Suitable for Docker
 * Compose, Railway, Render or any managed Postgres.
 */
export class PostgresRepository implements Repository {
  private readonly pool: PgPool;

  constructor(connectionString: string, pool?: PgPool) {
    this.pool = pool ?? new Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
  }

  async init(): Promise<void> {
    await runMigrations(this.pool);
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

  async claimBillingEvent(claim: BillingEventClaim): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO sg_billing_events (provider, event_id, event_type, status, received_at)
       VALUES ($1, $2, $3, 'processing', $4)
       ON CONFLICT (provider, event_id) DO NOTHING
       RETURNING event_id`,
      [claim.provider, claim.eventId, claim.eventType, claim.receivedAt],
    );
    return (result.rowCount ?? result.rows.length) > 0;
  }

  async completeBillingEvent(
    provider: string,
    eventId: string,
    completion: BillingEventCompletion,
  ): Promise<BillingEventRecord | null> {
    const result = await this.pool.query<BillingEventRow>(
      `UPDATE sg_billing_events
       SET status = $3, workspace_id = $4, plan = $5, processed_at = $6
       WHERE provider = $1 AND event_id = $2
       RETURNING *`,
      [provider, eventId, completion.status, completion.workspaceId, completion.plan, completion.processedAt],
    );
    return result.rows[0] ? mapBillingEvent(result.rows[0]) : null;
  }

  async releaseBillingEvent(provider: string, eventId: string): Promise<void> {
    await this.pool.query(
      "DELETE FROM sg_billing_events WHERE provider = $1 AND event_id = $2 AND status = 'processing'",
      [provider, eventId],
    );
  }

  async getBillingEvent(provider: string, eventId: string): Promise<BillingEventRecord | null> {
    const result = await this.pool.query<BillingEventRow>(
      "SELECT * FROM sg_billing_events WHERE provider = $1 AND event_id = $2",
      [provider, eventId],
    );
    return result.rows[0] ? mapBillingEvent(result.rows[0]) : null;
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const result = await this.pool.query<MemberRow>(
      "SELECT * FROM sg_workspace_members WHERE workspace_id = $1 ORDER BY created_at ASC, id ASC",
      [workspaceId],
    );
    return result.rows.map(mapMember);
  }

  async createMember(member: WorkspaceMember): Promise<WorkspaceMember> {
    const result = await this.pool.query<MemberRow>(
      `INSERT INTO sg_workspace_members (id, workspace_id, email, name, role, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING
       RETURNING *`,
      [member.id, member.workspaceId, member.email.toLowerCase(), member.name, member.role, member.createdAt],
    );
    if (!result.rows[0]) throw new DuplicateMemberError(member.workspaceId, member.email);
    return mapMember(result.rows[0]);
  }

  async getMember(workspaceId: string, id: string): Promise<WorkspaceMember | null> {
    const result = await this.pool.query<MemberRow>(
      "SELECT * FROM sg_workspace_members WHERE workspace_id = $1 AND id = $2",
      [workspaceId, id],
    );
    return result.rows[0] ? mapMember(result.rows[0]) : null;
  }

  async removeMember(workspaceId: string, id: string): Promise<boolean> {
    const result = await this.pool.query(
      "DELETE FROM sg_workspace_members WHERE workspace_id = $1 AND id = $2",
      [workspaceId, id],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listApiKeys(workspaceId: string): Promise<WorkspaceApiKey[]> {
    const result = await this.pool.query<ApiKeyRow>(
      "SELECT * FROM sg_workspace_api_keys WHERE workspace_id = $1 ORDER BY created_at DESC, id DESC",
      [workspaceId],
    );
    return result.rows.map(mapApiKey);
  }

  async createApiKey(apiKey: WorkspaceApiKey): Promise<WorkspaceApiKey> {
    const result = await this.pool.query<ApiKeyRow>(
      `INSERT INTO sg_workspace_api_keys
         (id, workspace_id, name, prefix, key_hash, scopes, created_by, created_at, last_used_at, revoked_at)
       VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9, $10)
       RETURNING *`,
      [
        apiKey.id,
        apiKey.workspaceId,
        apiKey.name,
        apiKey.prefix,
        apiKey.keyHash,
        apiKey.scopes,
        apiKey.createdBy,
        apiKey.createdAt,
        apiKey.lastUsedAt,
        apiKey.revokedAt,
      ],
    );
    return mapApiKey(result.rows[0]!);
  }

  async getApiKeyByHash(keyHash: string): Promise<WorkspaceApiKey | null> {
    const result = await this.pool.query<ApiKeyRow>(
      "SELECT * FROM sg_workspace_api_keys WHERE key_hash = $1",
      [keyHash],
    );
    return result.rows[0] ? mapApiKey(result.rows[0]) : null;
  }

  async revokeApiKey(workspaceId: string, id: string, revokedAt: string): Promise<WorkspaceApiKey | null> {
    const result = await this.pool.query<ApiKeyRow>(
      `UPDATE sg_workspace_api_keys
       SET revoked_at = COALESCE(revoked_at, $3)
       WHERE workspace_id = $1 AND id = $2
       RETURNING *`,
      [workspaceId, id, revokedAt],
    );
    return result.rows[0] ? mapApiKey(result.rows[0]) : null;
  }

  async touchApiKey(id: string, at: string): Promise<void> {
    await this.pool.query("UPDATE sg_workspace_api_keys SET last_used_at = $2 WHERE id = $1", [id, at]);
  }
}
