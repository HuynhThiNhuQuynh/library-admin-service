import { createHash, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Request, RequestHandler } from 'express';
import { env, JWT_PUBLIC_KEY, INBOUND_INTERNAL_KEYS } from '../config/env';
import { AppError, Errors } from '../common/errors';
import { clientIp } from '../common/http';
import { userClient } from '../integrations/clients';
import { UpstreamHttpError, UpstreamUnavailableError } from '../integrations/http-client';
import { CircuitOpenError } from '../integrations/circuit-breaker';

export interface AuthUser {
  id: number;
  /** Vai trò hiện tại lấy từ introspection (KHÔNG đọc từ JWT). */
  roles: string[];
  /** Access token gốc, để chuyển tiếp X-Admin-Access-Token khi gọi User Service. */
  token: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthUser;
      isInternalCall?: boolean;
      internalCaller?: string;
    }
  }
}

/**
 * Introspection bắt buộc với mọi request bảo vệ: kiểm tra phiên còn hiệu lực và lấy roles hiện tại.
 * KHÔNG cache (theo hợp đồng). Lỗi hạ tầng -> 503, không coi là token bị thu hồi.
 */
async function introspect(token: string): Promise<{ active: boolean; roles: string[] }> {
  try {
    return await userClient.introspect(token);
  } catch (err) {
    if (err instanceof UpstreamHttpError && err.status < 500) return { active: false, roles: [] };
    if (err instanceof UpstreamUnavailableError || err instanceof CircuitOpenError || err instanceof UpstreamHttpError) {
      throw Errors.serviceUnavailable();
    }
    throw err;
  }
}

async function authenticate(req: Request): Promise<AuthUser> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw Errors.tokenInvalid();
  const token = header.slice(7).trim();

  // 1) Verify chữ ký RS256 + issuer + audience + dung sai thời gian theo hợp đồng User Service.
  let payload: jwt.JwtPayload;
  let head: jwt.JwtHeader;
  try {
    const decoded = jwt.verify(token, JWT_PUBLIC_KEY, {
      algorithms: ['RS256'],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      clockTolerance: env.JWT_CLOCK_TOLERANCE_SEC,
      complete: true,
    });
    payload = decoded.payload as jwt.JwtPayload;
    head = decoded.header;
  } catch {
    throw Errors.tokenInvalid();
  }
  // 2) Kiểm tra header kid và typ đúng hợp đồng.
  if (head.kid !== env.JWT_KID || String(head.typ).toLowerCase() !== env.JWT_TYP.toLowerCase()) {
    throw Errors.tokenInvalid();
  }
  const id = Number(payload.sub);
  if (!Number.isInteger(id) || id <= 0) throw Errors.tokenInvalid();

  // 3) Introspection: phiên còn hiệu lực + roles hiện tại (không tin role do client khai).
  if (env.INTROSPECT_ENABLED) {
    const result = await introspect(token);
    if (!result.active) throw Errors.tokenInvalid();
    return { id, roles: result.roles, token };
  }
  // Chỉ dùng khi đặt sau Gateway tin cậy (mặc định bật introspection).
  return { id, roles: [], token };
}

/** JWT hợp lệ + có vai trò ADMIN (từ introspection). 401 nếu token sai/đã thu hồi, 403 nếu không phải ADMIN. */
export const requireAdmin: RequestHandler = async (req, _res, next) => {
  try {
    const user = await authenticate(req);
    if (!user.roles.includes('ADMIN')) throw Errors.forbidden();
    req.auth = user;
    next();
  } catch (err) {
    next(err);
  }
};

const digest = (s: string) => createHash('sha256').update(s).digest();
/** So khớp X-Internal-Api-Key với danh sách khóa Admin cấp cho từng bên gọi; trả tên bên gọi nếu khớp. */
function matchInternalKey(req: Request): string | null {
  const provided = req.header('x-internal-api-key');
  if (!provided) return null;
  const pd = digest(provided);
  for (const { key, caller } of INBOUND_INTERNAL_KEYS) {
    const kd = digest(key);
    if (pd.length === kd.length && timingSafeEqual(pd, kd)) return caller;
  }
  return null;
}

/**
 * Dùng cho GET /packages/{tier}: Admin (JWT) hoặc service nội bộ (X-Internal-Api-Key theo chiều gọi).
 * Không có JWT ADMIN và thiếu/sai khóa nội bộ -> 401 INTERNAL_KEY_INVALID.
 */
export const requireAdminOrInternal: RequestHandler = async (req, _res, next) => {
  try {
    if (req.headers.authorization) {
      const user = await authenticate(req);
      if (!user.roles.includes('ADMIN')) throw Errors.forbidden();
      req.auth = user;
      return next();
    }
    const caller = matchInternalKey(req);
    if (caller) {
      req.isInternalCall = true;
      req.internalCaller = caller;
      return next();
    }
    throw Errors.internalKeyInvalid();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    next(err);
  }
};

/** Lấy Admin đang thao tác (đã qua requireAdmin): id, IP và access token để ghi AuditLogs / gọi User. */
export function actorOf(req: Request): { id: number; ip: string | null; token: string } {
  if (!req.auth) throw Errors.tokenInvalid();
  return { id: req.auth.id, ip: clientIp(req), token: req.auth.token };
}
