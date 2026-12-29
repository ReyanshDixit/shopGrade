export interface ApiErrorShape extends Error {
  status?: number;
  code?: string;
  details?: unknown;
  requestId?: string;
}

export async function apiFetch<T>(
  input: string,
  init?: Omit<RequestInit, "body"> & { json?: unknown; body?: BodyInit | null },
): Promise<T> {
  const { json, headers, ...rest } = init ?? {};
  const perform = () =>
    fetch(input, {
      ...rest,
      credentials: "same-origin",
      headers: {
        ...(json !== undefined ? { "content-type": "application/json" } : {}),
        ...(headers ?? {}),
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });

  let response = await perform();
  if (
    response.status === 401 &&
    !input.startsWith("/api/auth/login") &&
    !input.startsWith("/api/auth/register") &&
    !input.startsWith("/api/auth/refresh")
  ) {
    const refreshed = await fetch("/api/auth/refresh", {
      method: "POST",
      credentials: "same-origin",
    });
    if (refreshed.ok) response = await perform();
  }

  const payload = (await response.json().catch(() => null)) as
    | { error?: { message?: string; code?: string; details?: unknown; requestId?: string } }
    | null;
  if (!response.ok) {
    const error = new Error(
      payload?.error?.message ?? `Request failed with status ${response.status}`,
    ) as ApiErrorShape;
    error.status = response.status;
    error.code = payload?.error?.code;
    error.details = payload?.error?.details;
    error.requestId = payload?.error?.requestId;
    throw error;
  }
  return payload as T;
}
