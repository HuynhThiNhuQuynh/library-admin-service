import { z } from 'zod';
import type { RequestHandler } from 'express';
import { AppError } from './errors';

/** Gắn errorCode cho từng lỗi zod để trả đúng mã trong hồ sơ thiết kế. */
export function issue(ctx: z.RefinementCtx, errorCode: string, message: string) {
  ctx.addIssue({ code: 'custom', message, params: { errorCode } });
}

/** Số nguyên từ query string (luôn là chuỗi) hoặc từ JSON. */
export function intField(opts: {
  min: number;
  max?: number;
  errorCode: string;
  message: string;
  default?: number;
  optional?: boolean;
}) {
  return z
    .unknown()
    .optional()
    .superRefine((v, ctx) => {
      if (v === undefined || v === '') {
        if (opts.default === undefined && !opts.optional) issue(ctx, opts.errorCode, opts.message);
        return;
      }
      const n = typeof v === 'string' ? (/^-?\d+$/.test(v.trim()) ? Number(v) : NaN) : v;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < opts.min || (opts.max !== undefined && n > opts.max)) {
        issue(ctx, opts.errorCode, opts.message);
      }
    })
    .transform((v): number | undefined => {
      if (v === undefined || v === '') return opts.default;
      return typeof v === 'string' ? Number(v) : (v as number);
    });
}

export const PAGINATION_MESSAGE = 'page phải từ 1; limit phải từ 1 đến 100';

export const paginationShape = {
  page: intField({ min: 1, errorCode: 'PAGINATION_INVALID', message: PAGINATION_MESSAGE, default: 1 }),
  limit: intField({ min: 1, max: 100, errorCode: 'PAGINATION_INVALID', message: PAGINATION_MESSAGE, default: 20 }),
};

export interface Validated {
  body?: unknown;
  query?: unknown;
  params?: unknown;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      valid: Validated;
    }
  }
}

/** Middleware validate body/query/params bằng zod; kết quả đã chuẩn hóa nằm ở req.valid. */
export function validate(schemas: { body?: z.ZodType; query?: z.ZodType; params?: z.ZodType }): RequestHandler {
  return (req, _res, next) => {
    req.valid = {};
    for (const key of ['params', 'query', 'body'] as const) {
      const schema = schemas[key];
      if (!schema) continue;
      const result = schema.safeParse(key === 'body' ? (req.body ?? {}) : req[key]);
      if (!result.success) {
        const first = result.error.issues[0];
        const params = (first as { params?: { errorCode?: string } } | undefined)?.params;
        return next(new AppError(400, params?.errorCode ?? 'VALIDATION_ERROR', first?.message ?? 'Dữ liệu không hợp lệ'));
      }
      req.valid[key] = result.data;
    }
    next();
  };
}

export function valid<T>(req: { valid: Validated }, key: keyof Validated): T {
  return req.valid[key] as T;
}
