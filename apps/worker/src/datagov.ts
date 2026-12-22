// data.gov.sg v2 real-time client. The key (optional) stays server-side in the DATAGOV_API_KEY secret.

export const DATAGOV_BASE = "https://api-open.data.gov.sg/v2/real-time/api";

export class SourceError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number | null,
  ) {
    super(message);
    this.name = "SourceError";
  }
}

export interface FetchResult {
  httpStatus: number;
  body: unknown;
}

export interface DatagovOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * GET one real-time endpoint. Retries twice on 429 (after Retry-After, at most 10 s: the limit is counted per
 * 10 s, and other Workers share our IP) and once on 5xx or a network error. Throws SourceError when the envelope's code is not 0.
 */
export async function fetchDatagov(path: string, opts: DatagovOptions = {}): Promise<FetchResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const headers: Record<string, string> = { accept: "application/json", "user-agent": "sg-observatory" };
  if (opts.apiKey) headers["x-api-key"] = opts.apiKey;

  let lastError: SourceError | null = null;
  for (let attempt = 0; attempt < (lastError?.httpStatus === 429 ? 3 : 2); attempt++) {
    let res: Response;
    try {
      res = await fetchImpl(DATAGOV_BASE + path, {
        headers,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
      });
    } catch (err) {
      lastError = new SourceError(`network: ${(err as Error).message}`, null);
      await sleep(2_000);
      continue;
    }

    if (res.status === 429 || res.status >= 500) {
      lastError = new SourceError(`HTTP ${res.status}`, res.status);
      const retryAfter = Number(res.headers.get("retry-after"));
      const waitMs = res.status === 429 ? Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 10_000, 10_000) : 2_000;
      await sleep(waitMs);
      continue;
    }
    if (!res.ok) throw new SourceError(`HTTP ${res.status}`, res.status);

    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new SourceError("response is not JSON", res.status);
    }
    const envelope = body as { code?: unknown; errorMsg?: unknown };
    if (envelope?.code !== 0) {
      throw new SourceError(`source error code ${String(envelope?.code)}: ${String(envelope?.errorMsg ?? "")}`, res.status);
    }
    return { httpStatus: res.status, body };
  }
  throw lastError ?? new SourceError("unreachable", null);
}
