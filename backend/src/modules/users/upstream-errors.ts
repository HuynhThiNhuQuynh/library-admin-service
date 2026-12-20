import { AppError, Errors } from '../../common/errors';
import { CircuitOpenError } from '../../integrations/circuit-breaker';
import { UpstreamHttpError, UpstreamUnavailableError } from '../../integrations/http-client';

const CONFLICT_MESSAGES: Record<string, string> = {
  LAST_ADMIN: 'Không thể thao tác trên Admin cuối cùng của hệ thống',
  STATUS_CONFLICT: 'Trạng thái tài khoản không cho phép thao tác này',
};

/** Chuyển lỗi từ User/Borrow Service sang lỗi chuẩn của Admin Service. */
export function translateUpstreamError(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (err instanceof UpstreamHttpError) {
    const code = err.body.errorCode;
    if (code === 'SESSION_REVOKE_FAILED') {
      throw new AppError(503, 'SESSION_REVOKE_FAILED', 'Không thể thu hồi phiên đăng nhập, thao tác chưa được áp dụng');
    }
    if (err.status === 404) throw Errors.userNotFound();
    if (err.status === 409) {
      const c = code ?? 'STATUS_CONFLICT';
      throw new AppError(409, c, CONFLICT_MESSAGES[c] ?? err.body.message ?? 'Xung đột dữ liệu');
    }
    if (err.status >= 400 && err.status < 500) {
      throw new AppError(400, code ?? 'VALIDATION_ERROR', err.body.message ?? 'Dữ liệu không hợp lệ');
    }
    throw Errors.serviceUnavailable();
  }
  if (err instanceof UpstreamUnavailableError || err instanceof CircuitOpenError) throw Errors.serviceUnavailable();
  throw err;
}

/** Gọi service nguồn và tự dịch lỗi. */
export async function up<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    return translateUpstreamError(err);
  }
}
