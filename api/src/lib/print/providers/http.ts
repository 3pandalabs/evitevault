import { PrintProviderError, classifyHttpStatus, type PrintProviderName } from "./types.js";

// One raw-fetch helper for the print adapters (the repo calls Stripe the same
// way: no SDK). Turns every failure into a PrintProviderError whose `kind`
// tells the order job whether to retry.

const TIMEOUT_MS = 20_000;

export async function requestJson<T>(
  provider: PrintProviderName,
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    // Network error, DNS, reset, timeout: the request may or may not have
    // landed, which is exactly what the idempotency key is for. Retry.
    const msg = err instanceof Error ? err.message : String(err);
    throw new PrintProviderError(provider, "transient", `network error: ${msg}`);
  }
  const text = await res.text().catch(() => "");
  let body: unknown = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text.slice(0, 200) };
    }
  }
  if (!res.ok) {
    throw new PrintProviderError(provider, classifyHttpStatus(res.status), `HTTP ${res.status} ${errorMessage(body)}`.trim(), res.status);
  }
  return body as T;
}

function errorMessage(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const b = body as { error?: { message?: unknown } | string; message?: unknown };
  if (typeof b.error === "string") return b.error;
  if (b.error && typeof b.error.message === "string") return b.error.message;
  if (typeof b.message === "string") return b.message;
  return "";
}
