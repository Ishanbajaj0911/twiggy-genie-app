/** Keeps the server's error code and extra fields, for the few errors the page can act on. */
export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly details: Record<string, unknown>) { super(message); }
}

/** Calls our JSON API and throws an Error with the server's readable message on failure. */
export async function api<T = unknown>(path: string, method = "GET", data?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    ...(data !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(data) }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(json?.error?.message ?? "Can't reach Twiggy. Check your connection and try again.", json?.error?.code ?? "UNREACHABLE", json?.error ?? {});
  return json as T;
}
