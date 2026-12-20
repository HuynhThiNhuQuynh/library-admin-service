import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Express 5 đã tự bắt lỗi async, nhưng wrapper giúp kiểu trả về rõ ràng và dễ test. */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function clientIp(req: Request): string | null {
  const raw = req.ip ?? req.socket.remoteAddress ?? null;
  if (!raw) return null;
  return raw.replace(/^::ffff:/, '').slice(0, 50);
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function buildPagination(page: number, limit: number, total: number): Pagination {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
