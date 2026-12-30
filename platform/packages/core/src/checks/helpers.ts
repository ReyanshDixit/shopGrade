import { clampScore, statusFromScore } from "../scoring";
import type {
  AuditCheckResult,
  CheckCategory,
  CheckImpact,
  CheckStatus,
  EvidenceItem,
  RuntimeProbe,
  StoreSnapshot,
} from "../types";

export interface CheckMeta {
  id: string;
  category: CheckCategory;
  title: string;
  weight: number;
  impact: CheckImpact;
}

export interface CheckContext {
  snapshot: StoreSnapshot;
  probe: RuntimeProbe | null;
}

export const SCORE_PASS = 100;
export const SCORE_WARN = 70;
export const SCORE_FAIL = 30;
export const SCORE_CRITICAL = 0;

export function evaluated(
  meta: CheckMeta,
  score: number,
  summary: string,
  recommendation: string | null,
  evidence: EvidenceItem[] = [],
): AuditCheckResult {
  const bounded = clampScore(score);
  return {
    ...meta,
    status: statusFromScore(bounded),
    score: bounded,
    summary,
    recommendation: bounded >= 100 ? null : recommendation,
    evidence,
  };
}

export function skipped(meta: CheckMeta, summary: string, evidence: EvidenceItem[] = []): AuditCheckResult {
  return {
    ...meta,
    status: "skip",
    score: null,
    summary,
    recommendation: null,
    evidence,
  };
}

export function thresholdScore(value: number, goodMax: number, warnMax: number): number {
  if (value <= goodMax) return SCORE_PASS;
  if (value <= warnMax) return SCORE_WARN;
  return SCORE_FAIL;
}

export function statusLabel(status: CheckStatus): string {
  switch (status) {
    case "pass":
      return "Passed";
    case "warn":
      return "Needs work";
    case "fail":
      return "Failed";
    default:
      return "Skipped";
  }
}
