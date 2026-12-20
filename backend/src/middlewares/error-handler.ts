import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError, Errors } from '../common/errors';
import { logger } from '../common/logger';
import { UpstreamHttpError, UpstreamUnavailableError } from '../integrations/http-client';
import { CircuitOpenError } from '../integrations/circuit-breaker';

const DB_CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'PROTOCOL_CONNECTION_LOST',
  'ER_CON_COUNT_ERROR',
  'ER_ACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
]);

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ success: false, errorCode: 'NOT_FOUND', message: `Không tìm thấy đường dẫn ${req.method} ${req.path}` });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (res.headersSent) return;

  if (err instanceof AppError) {
    res.status(err.status).json({ success: false, errorCode: err.errorCode, message: err.message, ...err.extra });
    return;
  }

  const e = err as { type?: string; status?: number; code?: string; fatal?: boolean };
  if (e.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, errorCode: 'BODY_INVALID', message: 'Dữ liệu gửi lên không phải JSON hợp lệ' });
    return;
  }
  if (e.type === 'entity.too.large') {
    res.status(413).json({ success: false, errorCode: 'PAYLOAD_TOO_LARGE', message: 'Dữ liệu gửi lên quá lớn' });
    return;
  }

  const isUnavailable =
    err instanceof UpstreamUnavailableError ||
    err instanceof CircuitOpenError ||
    (err instanceof UpstreamHttpError && err.status >= 500) ||
    e.fatal === true ||
    (typeof e.code === 'string' && DB_CONNECTION_CODES.has(e.code));
  if (isUnavailable) {
    logger.error({ err, reqId: req.id }, 'Phụ thuộc không khả dụng');
    const unavailable = Errors.serviceUnavailable();
    res.status(503).json({ success: false, errorCode: unavailable.errorCode, message: unavailable.message });
    return;
  }

  logger.error({ err, reqId: req.id }, 'Lỗi không xác định');
  res.status(500).json({ success: false, errorCode: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi hệ thống, vui lòng thử lại sau' });
};
