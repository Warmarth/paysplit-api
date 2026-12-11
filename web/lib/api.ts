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
  const d = (body as { detail?: unknown })?.detail;
  if (typeof d === "string") return { message: d };
  if (Array.isArray(d)) {
    const first = d[0] as { msg?: string; loc?: string[] };
    const field = first?.loc?.slice(-1)[0];
    return { message: `${field && field !== "body" ? `${field}: ` : ""}${(first?.msg || "Invalid input").replace(/^Value error, /, "")}` };
  }
  if (d && typeof d === "object") {
    const o = d as { message?: string; code?: string };
    return { message: o.message || "Something went wrong", code: o.code };
  }
  if (status === 429) return { message: "Too many attempts. Please wait a moment and try again." };
  if (status >= 500) return { message: "We're having trouble right now. Please try again." };
  return { message: "Something went wrong" };
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      credentials: "same-origin",
      headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: json !== undefined ? JSON.stringify(json) : init.body,
      ...rest,
    });
  } catch {
    throw new ApiError(0, "You appear to be offline. Check your connection and try again.");
  }
  if (!res.ok) {
    let body: unknown = null;
    try { body = await res.json(); } catch { /* not json */ }
    const { message, code } = messageFrom(res.status, body);
    throw new ApiError(res.status, message, code, (body as { detail?: unknown })?.detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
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
