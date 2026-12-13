// Thin fetch wrapper. Same-origin /api/* (proxied to FastAPI), cookie auth, typed errors.
export class ApiError extends Error {
  status: number;
  code?: string;
  detail: unknown;
  constructor(status: number, message: string, code?: string, detail?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

function messageFrom(status: number, body: unknown): { message: string; code?: string } {
  const detail = (body as { detail?: unknown })?.detail;
  if (typeof detail === "string") return { message: detail };
  if (Array.isArray(detail)) {
    const first = detail[0] as { msg?: string; loc?: string[] };
    const field = first?.loc?.slice(-1)[0];
    return { message: `${field && field !== "body" ? `${field}: ` : ""}${(first?.msg || "Invalid input").replace(/^Value error, /, "")}` };
  }
  if (detail && typeof detail === "object") {
    const o = detail as { message?: string; code?: string };
    return { message: o.message || "Something went wrong", code: o.code };
  }
  if (status === 429) return { message: "Too many attempts. Please wait a moment and try again." };
  if (status >= 500) return { message: "We're having trouble right now. Please try again." };
  return { message: "Something went wrong" };
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      credentials: "same-origin",
      headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: json !== undefined ? JSON.stringify(json) : init.body,
      ...rest,
    });
  } catch {
    throw new ApiError(0, "You appear to be offline. Check your connection and try again.");
  }
  if (!response.ok) {
    let body: unknown = null;
    try { body = await response.json(); } catch { /* not json */ }
    const { message, code } = messageFrom(response.status, body);
    throw new ApiError(response.status, message, code, (body as { detail?: unknown })?.detail);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const fetcher = <T,>(path: string) => api<T>(path);

export function download(path: string) {
  // Same-origin GET with the session cookie; the API sets Content-Disposition.
  const a = document.createElement("a");
  a.href = `/api${path}`;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
