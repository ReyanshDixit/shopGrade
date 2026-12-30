import { randomBytes } from "node:crypto";
import { initTRPC, TRPCError } from "@trpc/server";
import { redactUrl, requestAiReview, type AuditReport, type AuditMode, type Grade } from "@shopgrade/core";
import { BillingError, type BillingProvider } from "./billing";
import type { AppConfig } from "./config";
import { AI_REVIEW_LIMITS, PLANS, PLAN_ORDER, SHARE_EXPIRY_DAYS, limitsFor, type PlanId } from "./plans";
import { currentPeriod, type Annotation, type Repository, type StoredAudit, type UsageRecord, type Workspace } from "./repository";
import { auditIdSchema, reportInputSchema, shareTokenSchema, workspaceIdSchema } from "./schemas";
import type { Telemetry } from "./telemetry";
import { z } from "zod";

export interface AppContext {
  config: AppConfig;
  repo: Repository;
  billing: BillingProvider;
  telemetry: Telemetry;
  now: () => number;
  generateId: (prefix: string) => string;
  fetchImpl?: typeof fetch;
}

const t = initTRPC.context<AppContext>().create();
const procedure = t.procedure;

function defaultGenerateId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("base64url")}`;
}

export function createContext(deps: Omit<AppContext, "now" | "generateId"> & Partial<Pick<AppContext, "now" | "generateId">>): AppContext {
  return {
    ...deps,
    now: deps.now ?? (() => Date.now()),
    generateId: deps.generateId ?? defaultGenerateId,
  };
}

export interface UsageSummary {
  workspace: Workspace;
  period: string;
  plan: PlanId;
  auditsUsed: number;
  auditsLimit: number;
  auditsRemaining: number;
  aiReviewsUsed: number;
  aiReviewsLimit: number;
  aiReviewsRemaining: number;
}

export interface AuditListItem {
  id: string;
  workspaceId: string;
  url: string | null;
  host: string | null;
  label: string | null;
  mode: AuditMode;
  overall: number;
  grade: Grade;
  confidence: number;
  auditedAt: string;
  createdAt: string;
  updatedAt: string;
  shared: boolean;
}

function summarizeAudit(record: StoredAudit): AuditListItem {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    url: record.report.url,
    host: record.report.host,
    label: record.label,
    mode: record.report.mode,
    overall: record.report.score.overall,
    grade: record.report.score.grade,
    confidence: record.report.score.confidence,
    auditedAt: record.report.auditedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    shared: Boolean(record.shareToken),
  };
}

async function requireWorkspace(ctx: AppContext, workspaceId: string): Promise<Workspace> {
  const workspace = await ctx.repo.getWorkspace(workspaceId);
  if (!workspace) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Workspace not found. Call workspace.ensure before using workspace-scoped procedures.",
    });
  }
  return workspace;
}

async function requireAudit(ctx: AppContext, workspaceId: string, id: string): Promise<StoredAudit> {
  const audit = await ctx.repo.getAudit(workspaceId, id);
  if (!audit) throw new TRPCError({ code: "NOT_FOUND", message: "Report not found in this workspace." });
  return audit;
}

function toUsageSummary(workspace: Workspace, usage: UsageRecord | null, period: string): UsageSummary {
  const limits = limitsFor(workspace.plan);
  const auditsUsed = usage?.audits ?? 0;
  const aiReviewsUsed = usage?.aiReviews ?? 0;
  return {
    workspace,
    period,
    plan: workspace.plan,
    auditsUsed,
    auditsLimit: limits.auditsPerMonth,
    auditsRemaining: Math.max(0, limits.auditsPerMonth - auditsUsed),
    aiReviewsUsed,
    aiReviewsLimit: limits.aiReviewsPerMonth,
    aiReviewsRemaining: Math.max(0, limits.aiReviewsPerMonth - aiReviewsUsed),
  };
}

async function usageFor(ctx: AppContext, workspace: Workspace): Promise<UsageSummary> {
  const period = currentPeriod(ctx.now());
  const usage = await ctx.repo.getUsage(workspace.id, period);
  return toUsageSummary(workspace, usage, period);
}

function cleanReport(input: z.infer<typeof reportInputSchema>): AuditReport {
  const report = input as unknown as AuditReport;
  return {
    ...report,
    url: redactUrl(report.url),
  };
}

function mapBillingError(error: unknown): never {
  if (error instanceof BillingError) {
    const code =
      error.statusCode === 400
        ? "BAD_REQUEST"
        : error.statusCode === 403
          ? "FORBIDDEN"
          : error.statusCode === 404
            ? "NOT_FOUND"
            : error.statusCode === 503
              ? "PRECONDITION_FAILED"
              : error.statusCode === 429
                ? "TOO_MANY_REQUESTS"
                : "BAD_GATEWAY";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  throw error;
}

export const appRouter = t.router({
  health: t.router({
    ping: procedure.query(({ ctx }) => ({
      ok: true,
      service: ctx.config.telemetry.serviceName,
      time: new Date(ctx.now()).toISOString(),
      billingProvider: ctx.billing.name,
      aiConfigured: Boolean(ctx.config.ai.endpoint),
      repository: ctx.config.databaseUrl ? "postgres" : "memory",
    })),
  }),

  workspace: t.router({
    ensure: procedure
      .input(
        z
          .object({
            workspaceId: workspaceIdSchema.optional(),
            name: z.string().trim().min(1).max(60).optional(),
          })
          .optional(),
      )
      .mutation(async ({ ctx, input }): Promise<Workspace> => {
        if (input?.workspaceId) {
          const existing = await ctx.repo.getWorkspace(input.workspaceId);
          if (existing) return existing;
        }
        const id = input?.workspaceId ?? ctx.generateId("ws");
        if (id.length < 8) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Workspace id must be at least 8 characters." });
        }
        const workspace: Workspace = {
          id,
          name: input?.name ?? `Workspace ${id.slice(-4)}`,
          plan: "free",
          createdAt: new Date(ctx.now()).toISOString(),
          billingCustomerId: null,
          stripeSubscriptionId: null,
          whiteLabelName: null,
        };
        return ctx.repo.createWorkspace(workspace);
      }),

    rename: procedure
      .input(
        z.object({
          workspaceId: workspaceIdSchema,
          name: z.string().trim().min(1).max(60).optional(),
          whiteLabelName: z.string().trim().max(60).nullable().optional(),
        }),
      )
      .mutation(async ({ ctx, input }): Promise<Workspace> => {
        const workspace = await requireWorkspace(ctx, input.workspaceId);
        if (typeof input.whiteLabelName === "string" && input.whiteLabelName.length > 0 && workspace.plan !== "agency") {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "White-label report branding is available on the Agency plan.",
          });
        }
        const patch: Partial<Pick<Workspace, "name" | "whiteLabelName">> = {};
        if (input.name !== undefined) patch.name = input.name;
        if (input.whiteLabelName !== undefined) {
          const trimmed = input.whiteLabelName?.trim() ?? "";
          patch.whiteLabelName = trimmed.length > 0 ? trimmed : null;
        }
        const updated = await ctx.repo.updateWorkspace(workspace.id, patch);
        if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Workspace not found." });
        return updated;
      }),

    usage: procedure
      .input(z.object({ workspaceId: workspaceIdSchema }))
      .query(async ({ ctx, input }): Promise<UsageSummary> => {
        const workspace = await requireWorkspace(ctx, input.workspaceId);
        return usageFor(ctx, workspace);
      }),
  }),

  audits: t.router({
    record: procedure
      .input(
        z.object({
          workspaceId: workspaceIdSchema,
          report: reportInputSchema,
          label: z.string().trim().max(80).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const workspace = await requireWorkspace(ctx, input.workspaceId);
        const report = cleanReport(input.report);
        return ctx.telemetry.withSpan(
          "audits.record",
          { "workspace.id": workspace.id, "report.mode": report.mode, "report.grade": report.score.grade },
          async () => {
            const nowIso = new Date(ctx.now()).toISOString();
            const existing = await ctx.repo.getAudit(workspace.id, report.id);
            const period = currentPeriod(ctx.now());
            if (existing) {
              const updated = await ctx.repo.upsertAudit({
                ...existing,
                report,
                label: input.label ?? existing.label,
                updatedAt: nowIso,
              });
              ctx.telemetry.reportGeneration.add(1, { outcome: "updated", mode: report.mode });
              return { audit: updated, usage: await usageFor(ctx, workspace), counted: false };
            }
            const usage = (await ctx.repo.getUsage(workspace.id, period)) ?? {
              workspaceId: workspace.id,
              period,
              audits: 0,
              aiReviews: 0,
            };
            const limit = limitsFor(workspace.plan).auditsPerMonth;
            if (usage.audits >= limit) {
              ctx.telemetry.reportGeneration.add(1, { outcome: "limit_reached", mode: report.mode });
              throw new TRPCError({
                code: "TOO_MANY_REQUESTS",
                message: `Monthly audit limit reached (${limit} on the ${PLANS[workspace.plan].name} plan). Upgrade your plan or wait until next month.`,
              });
            }
            const created = await ctx.repo.upsertAudit({
              id: report.id,
              workspaceId: workspace.id,
              report,
              label: input.label ?? null,
              createdAt: nowIso,
              updatedAt: nowIso,
              shareToken: null,
              sharedAt: null,
            });
            await ctx.repo.incrementUsage(workspace.id, period, "audits", 1);
            ctx.telemetry.reportGeneration.add(1, { outcome: "success", mode: report.mode });
            ctx.telemetry.auditLatency.record(Math.max(0, report.durationMs), {
              mode: report.mode,
              grade: report.score.grade,
            });
            return { audit: created, usage: await usageFor(ctx, workspace), counted: true };
          },
        );
      }),

    list: procedure
      .input(z.object({ workspaceId: workspaceIdSchema, limit: z.number().int().min(1).max(100).default(50) }))
      .query(async ({ ctx, input }): Promise<{ audits: AuditListItem[]; total: number }> => {
        const workspace = await requireWorkspace(ctx, input.workspaceId);
        const [rows, total] = await Promise.all([
          ctx.repo.listAudits(workspace.id, input.limit),
          ctx.repo.countAudits(workspace.id),
        ]);
        return { audits: rows.map(summarizeAudit), total };
      }),

    get: procedure
      .input(z.object({ workspaceId: workspaceIdSchema, id: auditIdSchema }))
      .query(async ({ ctx, input }): Promise<StoredAudit | null> => {
        await requireWorkspace(ctx, input.workspaceId);
        return ctx.repo.getAudit(input.workspaceId, input.id);
      }),

    remove: procedure
      .input(z.object({ workspaceId: workspaceIdSchema, id: auditIdSchema }))
      .mutation(async ({ ctx, input }): Promise<{ ok: boolean }> => {
        await requireWorkspace(ctx, input.workspaceId);
        const ok = await ctx.repo.deleteAudit(input.workspaceId, input.id);
        return { ok };
      }),

    share: procedure
      .input(z.object({ workspaceId: workspaceIdSchema, id: auditIdSchema, rotate: z.boolean().optional() }))
      .mutation(async ({ ctx, input }) => {
        const workspace = await requireWorkspace(ctx, input.workspaceId);
        const audit = await requireAudit(ctx, workspace.id, input.id);
        if (audit.shareToken && !input.rotate) {
          const existing = await ctx.repo.getShare(audit.shareToken);
          if (existing && (!existing.expiresAt || new Date(existing.expiresAt).getTime() > ctx.now())) {
            return {
              token: existing.token,
              path: `/api/reports/${existing.token}`,
              createdAt: existing.createdAt,
              expiresAt: existing.expiresAt,
              rotated: false,
            };
          }
        }
        const nowMs = ctx.now();
        const createdAt = new Date(nowMs).toISOString();
        const expiresAt = new Date(nowMs + SHARE_EXPIRY_DAYS[workspace.plan] * 86_400_000).toISOString();
        const token = `shr_${randomBytes(18).toString("base64url")}`;
        if (audit.shareToken) await ctx.repo.deleteSharesForAudit(workspace.id, audit.id);
        const whiteLabelName = workspace.plan === "agency" ? workspace.whiteLabelName : null;
        await ctx.repo.upsertShare({
          token,
          auditId: audit.id,
          workspaceId: workspace.id,
          report: { ...audit.report, url: redactUrl(audit.report.url) },
          whiteLabelName,
          createdAt,
          expiresAt,
        });
        return {
          token,
          path: `/api/reports/${token}`,
          createdAt,
          expiresAt,
          rotated: Boolean(audit.shareToken),
        };
      }),
  }),

  share: t.router({
    get: procedure.input(z.object({ token: shareTokenSchema })).query(async ({ ctx, input }) => {
      const share = await ctx.repo.getShare(input.token);
      if (!share) throw new TRPCError({ code: "NOT_FOUND", message: "Share link not found." });
      if (share.expiresAt && new Date(share.expiresAt).getTime() <= ctx.now()) {
        throw new TRPCError({ code: "NOT_FOUND", message: "This share link has expired." });
      }
      return {
        report: share.report,
        whiteLabelName: share.whiteLabelName,
        sharedAt: share.createdAt,
        expiresAt: share.expiresAt,
      };
    }),
  }),

  ai: t.router({
    review: procedure
      .input(
        z.object({
          workspaceId: workspaceIdSchema,
          report: reportInputSchema,
          auditId: auditIdSchema.optional(),
          aiConsent: z.boolean(),
          model: z.string().trim().min(1).max(80).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        if (input.aiConsent !== true) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "AI review requires explicit consent. Set aiConsent to true after showing the user what will be sent.",
          });
        }
        const workspace = await requireWorkspace(ctx, input.workspaceId);
        const { endpoint, provider, apiKey, timeoutMs } = ctx.config.ai;
        if (!endpoint) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "AI review is not configured on this server. Set AI_ENDPOINT (and AI_MODEL) in the backend environment.",
          });
        }
        const stored = input.auditId ? await ctx.repo.getAudit(workspace.id, input.auditId) : null;
        if (input.auditId && !stored) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Report not found in this workspace." });
        }
        const period = currentPeriod(ctx.now());
        const usage = (await ctx.repo.getUsage(workspace.id, period)) ?? {
          workspaceId: workspace.id,
          period,
          audits: 0,
          aiReviews: 0,
        };
        const limit = AI_REVIEW_LIMITS[workspace.plan];
        if (usage.aiReviews >= limit) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: `Monthly AI review limit reached (${limit} on the ${PLANS[workspace.plan].name} plan).`,
          });
        }
        const report = stored ? stored.report : cleanReport(input.report);
        const model = input.model ?? ctx.config.ai.model;
        return ctx.telemetry.withSpan(
          "ai.review",
          { "workspace.id": workspace.id, "ai.provider": provider, "ai.model": model },
          async () => {
            const started = Date.now();
            let review;
            try {
              review = await requestAiReview(report, {
                provider,
                endpoint,
                model,
                apiKey: apiKey || undefined,
                timeoutMs,
                fetchImpl: ctx.fetchImpl,
              });
            } catch (error) {
              ctx.telemetry.aiReviewDuration.record(Math.max(0, Date.now() - started), {
                provider,
                model,
                outcome: "error",
              });
              throw new TRPCError({
                code: "BAD_GATEWAY",
                message: error instanceof Error ? error.message : "AI review failed.",
                cause: error,
              });
            }
            ctx.telemetry.aiReviewDuration.record(review.durationMs, { provider, model, outcome: "success" });
            await ctx.repo.incrementUsage(workspace.id, period, "aiReviews", 1);
            let attached = false;
            if (stored) {
              await ctx.repo.upsertAudit({
                ...stored,
                report: { ...stored.report, aiReview: review },
                updatedAt: new Date(ctx.now()).toISOString(),
              });
              attached = true;
            }
            return { review, attached, usage: await usageFor(ctx, workspace) };
          },
        );
      }),
  }),

  annotations: t.router({
    list: procedure
      .input(z.object({ workspaceId: workspaceIdSchema, auditId: auditIdSchema }))
      .query(async ({ ctx, input }): Promise<{ annotations: Annotation[] }> => {
        await requireAudit(ctx, input.workspaceId, input.auditId);
        const annotations = await ctx.repo.listAnnotations(input.workspaceId, input.auditId);
        return { annotations };
      }),

    create: procedure
      .input(
        z.object({
          workspaceId: workspaceIdSchema,
          auditId: auditIdSchema,
          checkId: z.string().trim().min(1).max(80).nullable().optional(),
          author: z.string().trim().min(1).max(60),
          body: z.string().trim().min(1).max(1000),
        }),
      )
      .mutation(async ({ ctx, input }): Promise<Annotation> => {
        await requireAudit(ctx, input.workspaceId, input.auditId);
        const existing = await ctx.repo.listAnnotations(input.workspaceId, input.auditId);
        if (existing.length >= 100) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Annotation limit reached (100 per report)." });
        }
        return ctx.repo.createAnnotation({
          id: ctx.generateId("ann"),
          workspaceId: input.workspaceId,
          auditId: input.auditId,
          checkId: input.checkId ?? null,
          author: input.author,
          body: input.body,
          resolved: false,
          createdAt: new Date(ctx.now()).toISOString(),
        });
      }),

    update: procedure
      .input(
        z.object({
          workspaceId: workspaceIdSchema,
          auditId: auditIdSchema,
          id: z.string().trim().min(3).max(80),
          body: z.string().trim().min(1).max(1000).optional(),
          resolved: z.boolean().optional(),
        }),
      )
      .mutation(async ({ ctx, input }): Promise<Annotation> => {
        await requireAudit(ctx, input.workspaceId, input.auditId);
        const updated = await ctx.repo.updateAnnotation(input.workspaceId, input.auditId, input.id, {
          body: input.body,
          resolved: input.resolved,
        });
        if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Annotation not found." });
        return updated;
      }),

    remove: procedure
      .input(z.object({ workspaceId: workspaceIdSchema, auditId: auditIdSchema, id: z.string().trim().min(3).max(80) }))
      .mutation(async ({ ctx, input }): Promise<{ ok: boolean }> => {
        await requireAudit(ctx, input.workspaceId, input.auditId);
        const ok = await ctx.repo.deleteAnnotation(input.workspaceId, input.auditId, input.id);
        return { ok };
      }),
  }),

  billing: t.router({
    plans: procedure.query(({ ctx }) => ({
      provider: ctx.billing.name,
      plans: PLAN_ORDER.map((id) => ({
        ...PLANS[id],
        aiReviewLimitPerMonth: AI_REVIEW_LIMITS[id],
        shareExpiryDays: SHARE_EXPIRY_DAYS[id],
      })),
    })),

    checkout: procedure
      .input(z.object({ workspaceId: workspaceIdSchema, plan: z.enum(["pro", "agency"]) }))
      .mutation(async ({ ctx, input }) => {
        const workspace = await requireWorkspace(ctx, input.workspaceId);
        try {
          return await ctx.billing.createCheckout({
            workspace,
            plan: input.plan,
            successUrl: ctx.config.billing.successUrl,
            cancelUrl: ctx.config.billing.cancelUrl,
          });
        } catch (error) {
          mapBillingError(error);
        }
      }),

    portal: procedure
      .input(z.object({ workspaceId: workspaceIdSchema }))
      .mutation(async ({ ctx, input }) => {
        const workspace = await requireWorkspace(ctx, input.workspaceId);
        try {
          return await ctx.billing.createPortal(workspace);
        } catch (error) {
          mapBillingError(error);
        }
      }),
  }),
});

export type AppRouter = typeof appRouter;
