import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { getAuthSecret } from "@/lib/env";
import { forbidden } from "@/lib/errors";
import { cacheGet, cacheSet } from "@/lib/cache";
import { containsSensitiveCredentials } from "./protocol";

/** HttpOnly visitor cookie that lets guests keep a stable, unguessable identity. */
export const VISITOR_COOKIE = "sg_vid";
export const VISITOR_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const CONVERSATION_TOKEN_TTL_SECONDS = 12 * 60 * 60;
export const CONVERSATION_HISTORY_TTL_SECONDS = 30 * 60;
export const MAX_CONVERSATION_HISTORY = 12;

const TOKEN_VERSION = "sgc1";

export interface ConversationTokenPayload {
  v: 1;
  /** Opaque conversation key used for server-side state and cache keys. */
  cid: string;
  /** Keyed fingerprint of the principal that owns this conversation. */
  sub: string;
  iat: number;
  exp: number;
}

export interface ResolvedConversation {
  /** Signed token echoed to the client and sent back on the next turn. */
  conversationId: string;
  /** Server-side key (never trusted from the client). */
  conversationKey: string;
  /** Keyed owner fingerprint stored with server-side history. */
  owner: string;
  /** Principal that created the conversation. */
  principal: string;
  created: boolean;
}

export function principalForUser(userId: string): string {
  return `user:${userId}`;
}

export function principalForVisitor(visitorId: string): string {
  return `guest:${visitorId}`;
}

function sign(value: string): string {
  return createHmac("sha256", getAuthSecret()).update(value).digest("base64url");
}

function ownerFingerprint(principal: string): string {
  return createHmac("sha256", getAuthSecret())
    .update(`shopgrade:conversation-owner:v1:${principal}`)
    .digest("base64url")
    .slice(0, 22);
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function encodePayload(payload: ConversationTokenPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodePayload(encoded: string): ConversationTokenPayload | null {
  try {
    const raw = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as unknown;
    if (!raw || typeof raw !== "object") return null;
    const record = raw as Record<string, unknown>;
    if (record.v !== 1) return null;
    if (typeof record.cid !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(record.cid)) return null;
    if (typeof record.sub !== "string" || record.sub.length < 8) return null;
    if (typeof record.iat !== "number" || typeof record.exp !== "number") return null;
    return {
      v: 1,
      cid: record.cid,
      sub: record.sub,
      iat: record.iat,
      exp: record.exp,
    };
  } catch {
    return null;
  }
}

function issueToken(cid: string, principal: string, nowMs: number): { token: string; payload: ConversationTokenPayload } {
  const iat = Math.floor(nowMs / 1000);
  const payload: ConversationTokenPayload = {
    v: 1,
    cid,
    sub: ownerFingerprint(principal),
    iat,
    exp: iat + CONVERSATION_TOKEN_TTL_SECONDS,
  };
  const body = `${TOKEN_VERSION}.${encodePayload(payload)}`;
  return { token: `${body}.${sign(body)}`, payload };
}

/**
 * Creates a new signed conversation token bound to a principal. The raw
 * principal (user id or visitor id) never leaves the server.
 */
export function createConversationToken(
  principal: string,
  options: { key?: string; nowMs?: number } = {},
): ResolvedConversation {
  const nowMs = options.nowMs ?? Date.now();
  const cid = options.key ?? randomUUID();
  const { token, payload } = issueToken(cid, principal, nowMs);
  return {
    conversationId: token,
    conversationKey: cid,
    owner: payload.sub,
    principal,
    created: true,
  };
}

/**
 * Verifies a conversation token's signature, expiry and ownership. Throws 403
 * when the token is missing/tampered/expired or belongs to another principal.
 */
export function verifyConversationToken(
  conversationId: string,
  allowedPrincipals: string[],
  nowMs: number = Date.now(),
): ResolvedConversation {
  const token = conversationId.trim();
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) {
    throw forbidden("This conversation link is not valid. Start a new conversation.");
  }
  const [version, encoded, signature] = parts as [string, string, string];
  if (!safeEqual(signature, sign(`${version}.${encoded}`))) {
    throw forbidden("This conversation link is not valid. Start a new conversation.");
  }
  const payload = decodePayload(encoded);
  if (!payload) {
    throw forbidden("This conversation link is not valid. Start a new conversation.");
  }
  if (payload.exp * 1000 <= nowMs) {
    throw forbidden("This conversation expired. Start a new conversation.");
  }
  const match = allowedPrincipals.find((principal) => safeEqual(payload.sub, ownerFingerprint(principal)));
  if (!match) {
    throw forbidden("This conversation belongs to a different session. Start a new conversation.");
  }
  return {
    conversationId: token,
    conversationKey: payload.cid,
    owner: payload.sub,
    principal: match,
    created: false,
  };
}

/**
 * Resolves the conversation for a request. New conversations are bound to the
 * caller's primary principal; existing tokens must verify and belong to one of
 * the caller's principals (signed-in user or their own guest visitor id).
 */
export function resolveConversation(input: {
  conversationId?: string;
  principals: string[];
  nowMs?: number;
}): ResolvedConversation {
  const principals = [...new Set(input.principals.filter(Boolean))];
  if (input.conversationId) {
    return verifyConversationToken(input.conversationId, principals, input.nowMs);
  }
  const primary = principals[0] ?? `unbound:${randomUUID()}`;
  return createConversationToken(primary, { nowMs: input.nowMs });
}

export function sanitizeHistoryForStorage(
  history: { role: string; content: string }[] | undefined,
): { role: "user" | "assistant"; content: string }[] {
  if (!Array.isArray(history)) return [];
  return history
    .filter(
      (entry): entry is { role: "user" | "assistant"; content: string } =>
        Boolean(entry) &&
        (entry.role === "user" || entry.role === "assistant") &&
        typeof entry.content === "string" &&
        entry.content.trim().length > 0 && !containsSensitiveCredentials(entry.content),
    )
    .map((entry) => ({ role: entry.role, content: entry.content.trim().slice(0, 2000) }))
    .slice(-MAX_CONVERSATION_HISTORY);
}

interface StoredConversation {
  owner: string;
  messages: { role: "user" | "assistant"; content: string }[];
}

function historyCacheKey(conversationKey: string): string {
  return `agent:conv:v2:${conversationKey}`;
}

/**
 * Loads server-side conversation history for the verified owner only. When
 * Redis is not configured this returns null and the route falls back to the
 * bounded client-supplied history.
 */
export async function loadConversationHistory(
  conversation: Pick<ResolvedConversation, "conversationKey" | "owner">,
): Promise<{ role: "user" | "assistant"; content: string }[] | null> {
  const stored = await cacheGet<StoredConversation>(historyCacheKey(conversation.conversationKey));
  if (!stored || stored.owner !== conversation.owner || !Array.isArray(stored.messages)) {
    return null;
  }
  return sanitizeHistoryForStorage(stored.messages);
}

/**
 * Appends a user/assistant turn to the server-side history after verifying the
 * owner fingerprint. A token from another session can never write here.
 */
export async function appendConversationHistory(
  conversation: Pick<ResolvedConversation, "conversationKey" | "owner">,
  turn: { role: "user" | "assistant"; content: string },
): Promise<void> {
  const existing = await loadConversationHistory(conversation);
  const messages = sanitizeHistoryForStorage([...(existing ?? []), turn]);
  const value: StoredConversation = { owner: conversation.owner, messages };
  await cacheSet(historyCacheKey(conversation.conversationKey), value, CONVERSATION_HISTORY_TTL_SECONDS);
}
