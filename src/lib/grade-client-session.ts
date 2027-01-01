export const GRADE_LEGACY_THREAD_KEY = "shopgrade_grade_thread_v1";
export const GRADE_SESSION_EVENT = "shopgrade:grade-session-changed";
export const GRADE_SESSION_SIGNAL_KEY = "shopgrade_grade_session_signal";

export function resetGradeClientSession(): void {
  if (typeof window === "undefined") return;
  try { window.sessionStorage.removeItem(GRADE_LEGACY_THREAD_KEY); } catch {}
  try { window.localStorage.setItem(GRADE_SESSION_SIGNAL_KEY, crypto.randomUUID()); } catch {}
  window.dispatchEvent(new Event(GRADE_SESSION_EVENT));
}

export async function readGradeOwner(signal?: AbortSignal): Promise<string | null> {
  const response = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store", signal });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Could not verify the active account");
  const payload = await response.json() as { user?: { id?: unknown } };
  if (typeof payload.user?.id !== "string" || !payload.user.id) throw new Error("Could not verify the active account");
  return payload.user.id;
}
