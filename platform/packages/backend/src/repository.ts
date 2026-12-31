import type { AuditReport } from "@shopgrade/core";
import type { PlanId } from "./plans";

export interface Workspace {
  id: string;
  name: string;
  plan: PlanId;
  createdAt: string;
  billingCustomerId: string | null;
  stripeSubscriptionId: string | null;
  whiteLabelName: string | null;
}

export interface StoredAudit {
  id: string;
  workspaceId: string;
  report: AuditReport;
  label: string | null;
  createdAt: string;
  updatedAt: string;
  shareToken: string | null;
  sharedAt: string | null;
}

export interface ShareRecord {
  token: string;
  auditId: string;
  workspaceId: string;
  report: AuditReport;
  whiteLabelName: string | null;
  createdAt: string;
  expiresAt: string | null;
}

export interface Annotation {
  id: string;
  workspaceId: string;
  auditId: string;
  checkId: string | null;
  author: string;
  body: string;
  resolved: boolean;
  createdAt: string;
}

export interface UsageRecord {
  workspaceId: string;
  period: string;
  audits: number;
  aiReviews: number;
}

export type UsageField = "audits" | "aiReviews";

export const MEMBER_ROLES = ["owner", "admin", "member"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export interface WorkspaceMember {
  id: string;
  workspaceId: string;
  email: string;
  name: string | null;
  role: MemberRole;
  createdAt: string;
}

export class DuplicateMemberError extends Error {
  constructor(workspaceId: string, email: string) {
    super(`A member with email ${email} already exists in workspace ${workspaceId}.`);
    this.name = "DuplicateMemberError";
  }
}

export const API_KEY_SCOPES = ["read", "write", "billing", "admin"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export interface WorkspaceApiKey {
  id: string;
  workspaceId: string;
  name: string;
  /** Public non-secret prefix for display, e.g. `sgk_ab12cd34`. */
  prefix: string;
  /** SHA-256 hex digest of the raw API key. Never returned to clients. */
  keyHash: string;
  scopes: ApiKeyScope[];
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export type WorkspaceApiKeySummary = Omit<WorkspaceApiKey, "keyHash">;

export type BillingEventStatus = "processing" | "processed" | "ignored";

export interface BillingEventClaim {
  provider: string;
  eventId: string;
  eventType: string;
  receivedAt: string;
}

export interface BillingEventCompletion {
  status: Extract<BillingEventStatus, "processed" | "ignored">;
  workspaceId: string | null;
  plan: string | null;
  processedAt: string;
}

export interface BillingEventRecord {
  provider: string;
  eventId: string;
  eventType: string;
  workspaceId: string | null;
  plan: string | null;
  status: BillingEventStatus;
  receivedAt: string;
  processedAt: string | null;
}

export interface Repository {
  init(): Promise<void>;
  close(): Promise<void>;
  getWorkspace(id: string): Promise<Workspace | null>;
  createWorkspace(workspace: Workspace): Promise<Workspace>;
  updateWorkspace(id: string, patch: Partial<Omit<Workspace, "id" | "createdAt">>): Promise<Workspace | null>;
  findWorkspaceByCustomerId(customerId: string): Promise<Workspace | null>;
  upsertAudit(record: StoredAudit): Promise<StoredAudit>;
  getAudit(workspaceId: string, id: string): Promise<StoredAudit | null>;
  listAudits(workspaceId: string, limit: number): Promise<StoredAudit[]>;
  deleteAudit(workspaceId: string, id: string): Promise<boolean>;
  countAudits(workspaceId: string): Promise<number>;
  upsertShare(share: ShareRecord): Promise<ShareRecord>;
  getShare(token: string): Promise<ShareRecord | null>;
  deleteSharesForAudit(workspaceId: string, auditId: string): Promise<void>;
  incrementUsage(workspaceId: string, period: string, field: UsageField, by?: number): Promise<UsageRecord>;
  getUsage(workspaceId: string, period: string): Promise<UsageRecord | null>;
  listAnnotations(workspaceId: string, auditId: string): Promise<Annotation[]>;
  createAnnotation(annotation: Annotation): Promise<Annotation>;
  updateAnnotation(
    workspaceId: string,
    auditId: string,
    id: string,
    patch: Partial<Pick<Annotation, "body" | "resolved" | "checkId">>,
  ): Promise<Annotation | null>;
  deleteAnnotation(workspaceId: string, auditId: string, id: string): Promise<boolean>;
  claimBillingEvent(claim: BillingEventClaim): Promise<boolean>;
  completeBillingEvent(
    provider: string,
    eventId: string,
    completion: BillingEventCompletion,
  ): Promise<BillingEventRecord | null>;
  releaseBillingEvent(provider: string, eventId: string): Promise<void>;
  getBillingEvent(provider: string, eventId: string): Promise<BillingEventRecord | null>;
  listMembers(workspaceId: string): Promise<WorkspaceMember[]>;
  createMember(member: WorkspaceMember): Promise<WorkspaceMember>;
  getMember(workspaceId: string, id: string): Promise<WorkspaceMember | null>;
  removeMember(workspaceId: string, id: string): Promise<boolean>;
  listApiKeys(workspaceId: string): Promise<WorkspaceApiKey[]>;
  createApiKey(apiKey: WorkspaceApiKey): Promise<WorkspaceApiKey>;
  getApiKeyByHash(keyHash: string): Promise<WorkspaceApiKey | null>;
  revokeApiKey(workspaceId: string, id: string, revokedAt: string): Promise<WorkspaceApiKey | null>;
  touchApiKey(id: string, at: string): Promise<void>;
}

export function currentPeriod(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 7);
}
