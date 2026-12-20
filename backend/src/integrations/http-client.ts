import { env } from '../config/env';
import { CircuitBreaker } from './circuit-breaker';

/** Service nguồn trả mã 4xx/5xx kèm body chuẩn { success:false, errorCode, message }. */
export class UpstreamHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: { errorCode?: string; message?: string; [k: string]: unknown },
  ) {
    super(body.message ?? `Upstream trả HTTP ${status}`);
    this.name = 'UpstreamHttpError';
  }
}

/** Không kết nối được, quá thời gian chờ hoặc dữ liệu trả về sai định dạng. */
export class UpstreamUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'UpstreamUnavailableError';
  }
}

export interface RequestOptions {
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  /** Gửi body dạng application/x-www-form-urlencoded (dùng cho introspection RFC 7662). */
  form?: Record<string, string>;
  /** Header bổ sung cho riêng request (ví dụ X-Admin-Access-Token). */
  headers?: Record<string, string>;
  /** Tổng thời gian tối đa cho cả các lần thử lại (dùng cho Dashboard: 3 giây). */
  deadlineMs?: number;
  retries?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * HTTP client gọi liên service theo quy ước hồ sơ:
 * timeout 3 giây, retry 2 lần (chỉ khi lỗi mạng/5xx), Circuit Breaker.
 * Mỗi chiều gọi dùng một khóa X-Internal-Api-Key riêng (apiKey truyền vào constructor).
 */
export class UpstreamClient {
  private readonly breaker: CircuitBreaker;

  constructor(
    readonly name: string,
    private readonly baseUrl: string,
    /** Khóa X-Internal-Api-Key của chiều gọi này (ví dụ ADMIN_TO_USER_KEY). */
    private readonly apiKey: string,
  ) {
    this.breaker = new CircuitBreaker(name, {
      isFailure: (err) =>
        err instanceof UpstreamUnavailableError || (err instanceof UpstreamHttpError && err.status >= 500),
    });
  }

  request<T = unknown>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    return this.breaker.exec(() => this.attempt<T>(method, path, opts));
  }

  private async attempt<T>(method: string, path: string, opts: RequestOptions): Promise<T> {
    const retries = opts.retries ?? env.UPSTREAM_RETRIES;
    const deadline = opts.deadlineMs ? Date.now() + opts.deadlineMs : Number.POSITIVE_INFINITY;
    const url = new URL(path, this.baseUrl);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }

    let lastError: Error = new UpstreamUnavailableError(`${this.name}: không có phản hồi`);
    for (let i = 0; i <= retries; i++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'X-Internal-Api-Key': this.apiKey,
          ...opts.headers,
        };
        let body: string | undefined;
        if (opts.form !== undefined) {
          headers['Content-Type'] = 'application/x-www-form-urlencoded';
          body = new URLSearchParams(opts.form).toString();
        } else if (opts.body !== undefined) {
          headers['Content-Type'] = 'application/json';
          body = JSON.stringify(opts.body);
        }
        const res = await fetch(url, {
          method,
          headers,
          body,
          signal: AbortSignal.timeout(Math.min(env.UPSTREAM_TIMEOUT_MS, remaining)),
        });
        const text = await res.text();
        let json: unknown = {};
        try {
          json = text ? JSON.parse(text) : {};
        } catch {
          if (res.ok) throw new UpstreamUnavailableError(`${this.name}: phản hồi không phải JSON`);
        }
        if (res.ok) return json as T;
        const err = new UpstreamHttpError(res.status, (json ?? {}) as UpstreamHttpError['body']);
        if (res.status < 500) throw err; // lỗi nghiệp vụ: không retry
        lastError = err;
      } catch (e) {
        if (e instanceof UpstreamHttpError && e.status < 500) throw e;
        lastError =
          e instanceof UpstreamHttpError || e instanceof UpstreamUnavailableError
            ? e
            : new UpstreamUnavailableError(`${this.name}: ${(e as Error).message}`, { cause: e });
      }
      if (i < retries) await sleep(Math.min(150 * (i + 1), Math.max(0, deadline - Date.now())));
    }
    throw lastError;
  }
}
