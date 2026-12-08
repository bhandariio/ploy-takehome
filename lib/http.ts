/**
 * Outbound HTTP for fetching store data and images.
 *
 * We identify honestly instead of spoofing a browser: Shopify's bot check
 * (Cloudflare) challenges requests that claim to be Chrome but do not behave
 * like one, while plain client user agents are served normally.
 */
export const USER_AGENT = "PloyAds/1.0";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class HttpError extends Error {
  constructor(
    message: string,
    readonly url: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export type FetchOptions = {
  fetch?: FetchLike;
  init?: RequestInit;
  /** Extra attempts after the first, for network errors, 429 and 5xx. */
  retries?: number;
  timeoutMs?: number;
  /** Longest wait between attempts, whatever Retry-After asks for. Keep it short when a person is waiting. */
  maxDelayMs?: number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function retryDelayMs(res: Response | null, attempt: number, maxDelayMs: number): number {
  const header = res?.headers.get("retry-after");
  const seconds = header ? Number(header) : NaN;
  const wanted = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 500 * 2 ** attempt;
  return Math.min(wanted, maxDelayMs);
}

/**
 * fetch with a timeout per attempt and retries for transient failures.
 * Returns the final Response (ok or not); throws only when every attempt
 * failed at the network level.
 */
export async function fetchWithRetry(url: string, opts: FetchOptions = {}): Promise<Response> {
  const { fetch = globalThis.fetch, init, retries = 3, timeoutMs = 20_000, maxDelayMs = 30_000, sleep = defaultSleep } = opts;
  const headers = new Headers(init?.headers);
  if (!headers.has("user-agent")) headers.set("user-agent", USER_AGENT);

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch(url, { ...init, headers, signal: init?.signal ?? AbortSignal.timeout(timeoutMs) });
      const transient = res.status === 429 || res.status >= 500;
      if (!transient || attempt === retries) return res;
      await res.body?.cancel();
    } catch (e) {
      lastError = e;
      if (attempt === retries) break;
    }
    await sleep(retryDelayMs(res, attempt, maxDelayMs));
  }
  throw new HttpError(`Request failed: ${url} (${String(lastError)})`, url, null);
}

/** Throws a descriptive HttpError for a non-2xx response. */
export async function assertOk(res: Response, url: string): Promise<void> {
  if (res.ok) return;
  const type = res.headers.get("content-type") ?? "";
  const blocked = (res.status === 403 || res.status === 429) && type.includes("text/html");
  await res.body?.cancel();
  throw new HttpError(
    blocked
      ? `${url} was blocked by the site's bot protection (HTTP ${res.status})`
      : `${url} returned HTTP ${res.status}`,
    url,
    res.status,
  );
}

/** GET a JSON document; throws if the response is not 2xx JSON. */
export async function fetchJson(url: string, opts: FetchOptions = {}): Promise<{ data: unknown; res: Response }> {
  const res = await fetchWithRetry(url, {
    ...opts,
    init: { ...opts.init, headers: { accept: "application/json", ...headersToObject(opts.init?.headers) } },
  });
  await assertOk(res, url);
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("json")) {
    await res.body?.cancel();
    throw new HttpError(`${url} did not return JSON (content-type: ${type || "none"})`, url, res.status);
  }
  return { data: await res.json(), res };
}

function headersToObject(h: HeadersInit | undefined): Record<string, string> {
  return Object.fromEntries(new Headers(h).entries());
}
