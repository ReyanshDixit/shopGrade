import type { AuditReport } from "@shopgrade/core";
import {
  DuplicateMemberError,
  type Annotation,
  type BillingEventClaim,
  type BillingEventCompletion,
  type BillingEventRecord,
  type Repository,
  type ShareRecord,
  type StoredAudit,
  type UsageField,
  type UsageRecord,
  type Workspace,
  type WorkspaceApiKey,
  type WorkspaceMember,
} from "./repository";

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * In-memory repository for local development, tests and single-process demos.
 * Data is lost on restart; configure DATABASE_URL for durable Postgres storage.
 */
export class MemoryRepository implements Repository {
  private readonly workspaces = new Map<string, Workspace>();
  private readonly audits = new Map<string, StoredAudit>();
  private readonly shares = new Map<string, ShareRecord>();
  private readonly usage = new Map<string, UsageRecord>();
  private readonly annotations = new Map<string, Annotation>();
  private readonly billingEvents = new Map<string, BillingEventRecord>();
  private readonly members = new Map<string, WorkspaceMember>();
  private readonly apiKeys = new Map<string, WorkspaceApiKey>();

  async init(): Promise<void> {
    return undefined;
  }

  async close(): Promise<void> {
    return undefined;
  }

  private auditKey(workspaceId: string, id: string): string {
    return `${workspaceId}\u0000${id}`;
  }

  async getWorkspace(id: string): Promise<Workspace | null> {
    const workspace = this.workspaces.get(id);
    return workspace ? clone(workspace) : null;
  }

  async createWorkspace(workspace: Workspace): Promise<Workspace> {
    const existing = this.workspaces.get(workspace.id);
    if (existing) return clone(existing);
    this.workspaces.set(workspace.id, clone(workspace));
    return clone(workspace);
  }

  async updateWorkspace(
    id: string,
    patch: Partial<Omit<Workspace, "id" | "createdAt">>,
  ): Promise<Workspace | null> {
    const workspace = this.workspaces.get(id);
    if (!workspace) return null;
    const updated: Workspace = {
      ...workspace,
      ...patch,
    };
    this.workspaces.set(id, updated);
    return clone(updated);
  }

  async findWorkspaceByCustomerId(customerId: string): Promise<Workspace | null> {
    for (const workspace of this.workspaces.values()) {
      if (workspace.billingCustomerId === customerId) return clone(workspace);
    }
    return null;
  }

  async upsertAudit(record: StoredAudit): Promise<StoredAudit> {
    const key = this.auditKey(record.workspaceId, record.id);
    const existing = this.audits.get(key);
    const merged: StoredAudit = existing
      ? {
          ...existing,
          ...record,
          createdAt: existing.createdAt,
          shareToken: existing.shareToken ?? record.shareToken,
          sharedAt: existing.sharedAt ?? record.sharedAt,
          label: record.label ?? existing.label,
        }
      : record;
    this.audits.set(key, clone(merged));
    return clone(merged);
  }

  async getAudit(workspaceId: string, id: string): Promise<StoredAudit | null> {
    const record = this.audits.get(this.auditKey(workspaceId, id));
    return record ? clone(record) : null;
  }

  async listAudits(workspaceId: string, limit: number): Promise<StoredAudit[]> {
    const rows: StoredAudit[] = [];
    for (const record of this.audits.values()) {
      if (record.workspaceId === workspaceId) rows.push(clone(record));
    }
    rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
    return rows.slice(0, limit);
  }

  async deleteAudit(workspaceId: string, id: string): Promise<boolean> {
    const key = this.auditKey(workspaceId, id);
    const existing = this.audits.get(key);
    if (!existing) return false;
    if (existing.shareToken) this.shares.delete(existing.shareToken);
    for (const [annotationKey, annotation] of this.annotations.entries()) {
      if (annotation.workspaceId === workspaceId && annotation.auditId === id) this.annotations.delete(annotationKey);
    }
    this.audits.delete(key);
    return true;
  }

  async countAudits(workspaceId: string): Promise<number> {
    let count = 0;
    for (const record of this.audits.values()) if (record.workspaceId === workspaceId) count += 1;
    return count;
  }

  async upsertShare(share: ShareRecord): Promise<ShareRecord> {
    this.shares.set(share.token, clone(share));
    const key = this.auditKey(share.workspaceId, share.auditId);
    const audit = this.audits.get(key);
    if (audit) {
      audit.shareToken = share.token;
      audit.sharedAt = share.createdAt;
    }
    return clone(share);
  }

  async getShare(token: string): Promise<ShareRecord | null> {
    const share = this.shares.get(token);
    return share ? clone(share) : null;
  }

  async deleteSharesForAudit(workspaceId: string, auditId: string): Promise<void> {
    for (const [token, share] of this.shares.entries()) {
      if (share.workspaceId === workspaceId && share.auditId === auditId) this.shares.delete(token);
    }
  }

  async incrementUsage(workspaceId: string, period: string, field: UsageField, by = 1): Promise<UsageRecord> {
    const key = `${workspaceId}\u0000${period}`;
    const existing = this.usage.get(key) ?? { workspaceId, period, audits: 0, aiReviews: 0 };
    const updated: UsageRecord = {
      ...existing,
      [field]: existing[field] + by,
    };
    this.usage.set(key, updated);
    return clone(updated);
  }

  async getUsage(workspaceId: string, period: string): Promise<UsageRecord | null> {
    const record = this.usage.get(`${workspaceId}\u0000${period}`);
    return record ? clone(record) : null;
  }

  private annotationKey(workspaceId: string, auditId: string, id: string): string {
    return `${workspaceId}\u0000${auditId}\u0000${id}`;
  }

  async listAnnotations(workspaceId: string, auditId: string): Promise<Annotation[]> {
    const rows: Annotation[] = [];
    for (const annotation of this.annotations.values()) {
      if (annotation.workspaceId === workspaceId && annotation.auditId === auditId) rows.push(clone(annotation));
    }
    rows.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    return rows;
  }

  async createAnnotation(annotation: Annotation): Promise<Annotation> {
    this.annotations.set(this.annotationKey(annotation.workspaceId, annotation.auditId, annotation.id), clone(annotation));
    return clone(annotation);
  }

  async updateAnnotation(
    workspaceId: string,
    auditId: string,
    id: string,
    patch: Partial<Pick<Annotation, "body" | "resolved" | "checkId">>,
  ): Promise<Annotation | null> {
    const key = this.annotationKey(workspaceId, auditId, id);
    const existing = this.annotations.get(key);
    if (!existing) return null;
    const updated: Annotation = { ...existing, ...patch };
    this.annotations.set(key, updated);
    return clone(updated);
  }

  async deleteAnnotation(workspaceId: string, auditId: string, id: string): Promise<boolean> {
    return this.annotations.delete(this.annotationKey(workspaceId, auditId, id));
  }

  private billingEventKey(provider: string, eventId: string): string {
    return `${provider}\u0000${eventId}`;
  }

  async claimBillingEvent(claim: BillingEventClaim): Promise<boolean> {
    const key = this.billingEventKey(claim.provider, claim.eventId);
    if (this.billingEvents.has(key)) return false;
    this.billingEvents.set(key, {
      provider: claim.provider,
      eventId: claim.eventId,
      eventType: claim.eventType,
      workspaceId: null,
      plan: null,
      status: "processing",
      receivedAt: claim.receivedAt,
      processedAt: null,
    });
    return true;
  }

  async completeBillingEvent(
    provider: string,
    eventId: string,
    completion: BillingEventCompletion,
  ): Promise<BillingEventRecord | null> {
    const key = this.billingEventKey(provider, eventId);
    const existing = this.billingEvents.get(key);
    if (!existing) return null;
    const updated: BillingEventRecord = {
      ...existing,
      status: completion.status,
      workspaceId: completion.workspaceId,
      plan: completion.plan,
      processedAt: completion.processedAt,
    };
    this.billingEvents.set(key, updated);
    return clone(updated);
  }

  async releaseBillingEvent(provider: string, eventId: string): Promise<void> {
    const key = this.billingEventKey(provider, eventId);
    const existing = this.billingEvents.get(key);
    if (existing?.status === "processing") this.billingEvents.delete(key);
  }

  async getBillingEvent(provider: string, eventId: string): Promise<BillingEventRecord | null> {
    const record = this.billingEvents.get(this.billingEventKey(provider, eventId));
    return record ? clone(record) : null;
  }

  private memberKey(workspaceId: string, id: string): string {
    return `${workspaceId}\u0000${id}`;
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const rows: WorkspaceMember[] = [];
    for (const member of this.members.values()) {
      if (member.workspaceId === workspaceId) rows.push(clone(member));
    }
    rows.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id)));
    return rows;
  }

  async createMember(member: WorkspaceMember): Promise<WorkspaceMember> {
    const duplicate = await this.findMemberByEmail(member.workspaceId, member.email);
    if (duplicate) throw new DuplicateMemberError(member.workspaceId, member.email);
    const normalized = { ...member, email: member.email.toLowerCase() };
    this.members.set(this.memberKey(member.workspaceId, member.id), clone(normalized));
    return clone(normalized);
  }

  async getMember(workspaceId: string, id: string): Promise<WorkspaceMember | null> {
    const member = this.members.get(this.memberKey(workspaceId, id));
    return member ? clone(member) : null;
  }

  private async findMemberByEmail(workspaceId: string, email: string): Promise<WorkspaceMember | null> {
    const needle = email.toLowerCase();
    for (const member of this.members.values()) {
      if (member.workspaceId === workspaceId && member.email.toLowerCase() === needle) return member;
    }
    return null;
  }

  async removeMember(workspaceId: string, id: string): Promise<boolean> {
    return this.members.delete(this.memberKey(workspaceId, id));
  }

  async listApiKeys(workspaceId: string): Promise<WorkspaceApiKey[]> {
    const rows: WorkspaceApiKey[] = [];
    for (const apiKey of this.apiKeys.values()) {
      if (apiKey.workspaceId === workspaceId) rows.push(clone(apiKey));
    }
    rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id.localeCompare(b.id)));
    return rows;
  }

  async createApiKey(apiKey: WorkspaceApiKey): Promise<WorkspaceApiKey> {
    this.apiKeys.set(apiKey.id, clone(apiKey));
    return clone(apiKey);
  }

  async getApiKeyByHash(keyHash: string): Promise<WorkspaceApiKey | null> {
    for (const apiKey of this.apiKeys.values()) {
      if (apiKey.keyHash === keyHash) return clone(apiKey);
    }
    return null;
  }

  async revokeApiKey(workspaceId: string, id: string, revokedAt: string): Promise<WorkspaceApiKey | null> {
    const existing = this.apiKeys.get(id);
    if (!existing || existing.workspaceId !== workspaceId) return null;
    const updated: WorkspaceApiKey = { ...existing, revokedAt: existing.revokedAt ?? revokedAt };
    this.apiKeys.set(id, updated);
    return clone(updated);
  }

  async touchApiKey(id: string, at: string): Promise<void> {
    const existing = this.apiKeys.get(id);
    if (!existing) return;
    this.apiKeys.set(id, { ...existing, lastUsedAt: at });
  }

  seedReportForTests(workspaceId: string, report: AuditReport): StoredAudit {
    const now = new Date().toISOString();
    const record: StoredAudit = {
      id: report.id,
      workspaceId,
      report,
      label: null,
      createdAt: now,
      updatedAt: now,
      shareToken: null,
      sharedAt: null,
    };
    this.audits.set(this.auditKey(workspaceId, report.id), clone(record));
    return clone(record);
  }
}
