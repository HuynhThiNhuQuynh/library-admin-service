export class CircuitOpenError extends Error {
  constructor(name: string) {
    super(`Circuit breaker "${name}" đang mở`);
    this.name = 'CircuitOpenError';
  }
}

type State = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface BreakerOptions {
  failureThreshold?: number; // số lỗi liên tiếp để mở mạch
  resetTimeoutMs?: number; // thời gian chờ trước khi thử lại (half-open)
  isFailure?: (err: unknown) => boolean; // lỗi nào được tính là "service hỏng"
}

/** Circuit Breaker đơn giản: CLOSED -> OPEN (sau N lỗi liên tiếp) -> HALF_OPEN (thử 1 request) -> CLOSED. */
export class CircuitBreaker {
  private state: State = 'CLOSED';
  private failures = 0;
  private openedAt = 0;
  private probing = false;
  private readonly threshold: number;
  private readonly resetMs: number;
  private readonly isFailure: (err: unknown) => boolean;

  constructor(
    private readonly name: string,
    opts: BreakerOptions = {},
  ) {
    this.threshold = opts.failureThreshold ?? 5;
    this.resetMs = opts.resetTimeoutMs ?? 10_000;
    this.isFailure = opts.isFailure ?? (() => true);
  }

  get currentState(): State {
    return this.state;
  }

  async exec<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'OPEN') {
      if (Date.now() - this.openedAt < this.resetMs) throw new CircuitOpenError(this.name);
      this.state = 'HALF_OPEN';
    }
    if (this.state === 'HALF_OPEN') {
      if (this.probing) throw new CircuitOpenError(this.name);
      this.probing = true;
    }
    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      if (this.isFailure(err)) this.onFailure();
      else this.onSuccess(); // lỗi nghiệp vụ (4xx) nghĩa là service vẫn sống
      throw err;
    } finally {
      this.probing = false;
    }
  }

  private onSuccess() {
    this.failures = 0;
    this.state = 'CLOSED';
  }

  private onFailure() {
    this.failures += 1;
    if (this.state === 'HALF_OPEN' || this.failures >= this.threshold) {
      this.state = 'OPEN';
      this.openedAt = Date.now();
    }
  }
}
