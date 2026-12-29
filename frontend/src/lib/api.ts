/**
 * API client.
 *  - The access token lives only in memory (never localStorage), so injected scripts can't steal
 *    it from storage. The refresh token is an httpOnly cookie the browser sends to /api/auth.
 *  - On a 401 "token_expired", it refreshes once (shared by parallel requests) and retries.
 */
const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";

let accessToken: string | null = null;
let onSessionLost: (() => void) | null = null;

export const setAccessToken = (t: string | null) => (accessToken = t);
export const onSignedOut = (fn: () => void) => (onSessionLost = fn);
export const apiUrl = (path: string) => `${BASE}${path}`;

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

async function parse(res: Response) {
  if (res.status === 204) return null;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = body?.error ?? {};
    throw new ApiError(res.status, e.code ?? "error", e.message ?? `Request failed (${res.status})`, e.details?.fields ?? {});
  }
  return body;
}

let refreshing: Promise<boolean> | null = null;

let inflight: Promise<unknown> | null = null;

/**
 * Exchanges the refresh cookie for a new access token; returns the user, or null if signed out.
 * One refresh at a time; parallel callers share it. Retries once if another tab just rotated the cookie. */
export function refreshSession<U = unknown>(): Promise<U | null> {
  inflight ??= (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(apiUrl("/api/auth/refresh"), { method: "POST", credentials: "include" });
        const body = await parse(res);
        setAccessToken(body.accessToken);
        return body.user;
      } catch (e) {
        if (e instanceof ApiError && e.code === "refresh_race" && attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        break;
      }
    }
    setAccessToken(null);
    return null;
  })().finally(() => (inflight = null));
  return inflight as Promise<U | null>;
}

/** JSON by default; pass a Blob/File as `body` to upload it as-is (its type becomes the Content-Type). */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string>; retry?: boolean } = {}): Promise<T> {
  const { method = "GET", body, retry = true } = opts;
  const isFile = typeof Blob !== "undefined" && body instanceof Blob;
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      method,
      credentials: "include",
      headers: {
        ...(body !== undefined ? { "Content-Type": isFile ? (body as Blob).type || "application/octet-stream" : "application/json" } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...opts.headers,
      },
      body: body === undefined ? undefined : isFile ? (body as Blob) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network", "Can't reach the server. Check your connection and try again.");
  }

  if (res.status === 401 && retry && !path.startsWith("/api/auth/")) {
    const code = (await res.clone().json().catch(() => null))?.error?.code;
    if (code === "token_expired" || code === "unauthorized" || code === "invalid_token") {
      refreshing ??= refreshSession().then((u) => u !== null).finally(() => (refreshing = null));
      if (await refreshing) return api<T>(path, { ...opts, retry: false });
      onSessionLost?.();
    }
  }
  return parse(res) as Promise<T>;
}
