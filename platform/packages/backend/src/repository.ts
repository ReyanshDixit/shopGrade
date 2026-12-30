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
}

export function currentPeriod(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 7);
}
