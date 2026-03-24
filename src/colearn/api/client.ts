const stripSlash = (s: string) => s.replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function joinUrl(apiOrigin: string, path: string): string {
  const base = stripSlash(apiOrigin);
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${base}${p}`;
}

export interface ApiFetchOptions {
  method?: string;
  token?: string;
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
}

/**
 * JSON REST helper for Colearn Buddy API. Sets Bearer token when provided.
 * Throws {@link ApiError} on non-2xx with message from Nest `message` field when present.
 */
export async function apiFetch<T>(apiOrigin: string, path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { method = "GET", token, body, formData, signal } = options;
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  let reqBody: BodyInit | undefined;
  if (formData) {
    reqBody = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    reqBody = JSON.stringify(body);
  }

  const res = await fetch(joinUrl(apiOrigin, path), {
    method,
    headers,
    body: reqBody,
    signal,
  });

  if (!res.ok) {
    let message = res.statusText || `HTTP ${res.status}`;
    let parsed: unknown;
    try {
      parsed = await res.json();
      if (parsed && typeof parsed === "object" && "message" in parsed) {
        const m = (parsed as { message: unknown }).message;
        if (Array.isArray(m)) {
          message = m.map(String).join(", ");
        } else if (typeof m === "string") {
          message = m;
        }
      }
    } catch {
      try {
        const t = await res.text();
        if (t) message = t.slice(0, 500);
      } catch {
        /* noop */
      }
    }
    throw new ApiError(res.status, message, parsed);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const ct = res.headers.get("content-type");
  if (ct?.includes("application/json")) {
    return (await res.json()) as T;
  }

  return undefined as T;
}
