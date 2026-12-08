/**
 * Centralized fetch wrapper.
 *
 * The backend authenticates requests via an `x-session-id` header (see
 * src/server/index.ts preHandler hook) - it does NOT use cookies, even
 * though `credentials: 'include'` is harmless to keep. Every request that
 * needs to be authenticated MUST include this header, otherwise the
 * backend treats it as an anonymous session and returns 401, which is
 * what caused "Failed to load workspace settings" / workspace errors.
 */
export function getSessionId(): string | null {
  return sessionStorage.getItem('session_id') || localStorage.getItem('session_id');
}

export function setSessionId(sessionId: string): void {
  localStorage.setItem('session_id', sessionId);
  sessionStorage.setItem('session_id', sessionId);
}

export function clearSessionId(): void {
  localStorage.removeItem('session_id');
  sessionStorage.removeItem('session_id');
}

export async function apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const sessionId = getSessionId();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers: Record<string, string> = {
    ...(options.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };

  if (sessionId) {
    headers['x-session-id'] = sessionId;
  }

  return fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });
}

export async function apiJson<T = any>(url: string, options: RequestInit = {}): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await apiFetch(url, options);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}
