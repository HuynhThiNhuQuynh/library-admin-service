import type { z } from 'zod';
import { env } from '../config/env';
import { UpstreamClient, UpstreamUnavailableError, type RequestOptions } from './http-client';
import {
  bookStatsSchema,
  borrowStatsSchema,
  membershipChangeSchema,
  readStatsSchema,
  revenueStatsSchema,
  roleChangeSchema,
  statusChangeSchema,
  upstreamUserSchema,
  userListSchema,
  userStatsSchema,
  type Role,
  type Tier,
  type UserStatus,
} from './contracts';

const userHttp = new UpstreamClient('user-service', env.USER_SERVICE_URL, env.ADMIN_TO_USER_KEY);
const bookHttp = new UpstreamClient('book-service', env.BOOK_SERVICE_URL, env.ADMIN_TO_BOOK_KEY);
const borrowHttp = new UpstreamClient('borrow-service', env.BORROW_SERVICE_URL, env.ADMIN_TO_BORROW_KEY);

/**
 * Thao tác có actor ADMIN (đổi vai trò / trạng thái / hạng): kèm JWT của Admin đang thao tác
 * qua header X-Admin-Access-Token (không tiền tố Bearer) theo mục 4.1 hợp đồng xác thực.
 */
const adminActor = (token: string) => ({ headers: { 'X-Admin-Access-Token': token } });

async function call<S extends z.ZodType>(
  http: UpstreamClient,
  schema: S,
  method: string,
  path: string,
  opts?: RequestOptions,
  pick: (json: any) => unknown = (j) => j?.data,
): Promise<z.infer<S>> {
  const json = await http.request(method, path, opts);
  const parsed = schema.safeParse(pick(json));
  if (!parsed.success) {
    throw new UpstreamUnavailableError(`${http.name}: dữ liệu trả về sai định dạng`, { cause: parsed.error });
  }
  return parsed.data;
}

const I = '/api/v1/internal';

export const userClient = {
  list: (q: { keyword?: string; membershipTier?: Tier; page: number; limit: number }) =>
    call(userHttp, userListSchema, 'GET', `${I}/users`, { query: q }, (j) => j),
  getById: (id: number) => call(userHttp, upstreamUserSchema, 'GET', `${I}/users/${id}`),
  changeRole: (id: number, role: Role, actorToken: string) =>
    call(userHttp, roleChangeSchema, 'PATCH', `${I}/users/${id}/role`, { body: { role }, ...adminActor(actorToken) }),
  changeStatus: (id: number, status: UserStatus, actorToken: string) =>
    call(userHttp, statusChangeSchema, 'PATCH', `${I}/users/${id}/status`, { body: { status }, ...adminActor(actorToken) }),
  changeMembership: (id: number, membershipTier: Tier, vipExpiredAt: string | null, actorToken: string) =>
    call(userHttp, membershipChangeSchema, 'PATCH', `${I}/users/${id}/membership`, {
      body: { membershipTier, vipExpiredAt },
      ...adminActor(actorToken),
    }),
  /**
   * Introspection RFC 7662: form-urlencoded, trả về trực tiếp (không envelope).
   * Lấy roles hiện tại từ đây (role KHÔNG nằm trong JWT); active=false nếu phiên bị thu hồi.
   */
  async introspect(token: string): Promise<{ active: boolean; roles: string[] }> {
    const json = await userHttp.request<{ active?: boolean; roles?: unknown }>(
      'POST',
      `${I}/oauth2/introspect`,
      { form: { token, token_type_hint: 'access_token' }, retries: 0 },
    );
    const roles = Array.isArray(json.roles) ? json.roles.filter((r): r is string => typeof r === 'string') : [];
    return { active: json.active === true, roles };
  },
  statsUsers: (from: string, to: string, granularity: string, deadlineMs?: number) =>
    call(userHttp, userStatsSchema, 'GET', `${I}/stats/users`, { query: { from, to, granularity }, deadlineMs }),
  statsMembershipRevenue: (from: string, to: string, granularity: string, deadlineMs?: number) =>
    call(userHttp, revenueStatsSchema, 'GET', `${I}/stats/membership-revenue`, { query: { from, to, granularity }, deadlineMs }),
};

export const bookClient = {
  statsBooks: (deadlineMs?: number) => call(bookHttp, bookStatsSchema, 'GET', `${I}/stats/books`, { deadlineMs }),
  statsReads: (from: string, to: string, granularity: string, deadlineMs?: number) =>
    call(bookHttp, readStatsSchema, 'GET', `${I}/stats/reads`, { query: { from, to, granularity }, deadlineMs }),
};

export const borrowClient = {
  statsBorrows: (from: string, to: string, granularity: string, deadlineMs?: number) =>
    call(borrowHttp, borrowStatsSchema, 'GET', `${I}/stats/borrows`, { query: { from, to, granularity }, deadlineMs }),
  /** Số phiếu chưa trả (PENDING, APPROVED, OVERDUE) của một người dùng. */
  async countUnreturned(userId: number): Promise<number> {
    const json = await borrowHttp.request<{ data?: { count?: number } }>('GET', `${I}/borrows/unreturned-count`, {
      query: { userId },
    });
    const count = json.data?.count;
    if (typeof count !== 'number') throw new UpstreamUnavailableError('borrow-service: dữ liệu trả về sai định dạng');
    return count;
  },
};
