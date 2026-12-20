/**
 * Mock User / Book / Borrow Service cho Admin Service.
 * Cài đặt các endpoint "đề xuất" trong sheet Upstream_Needs của hồ sơ thiết kế API:
 *   /api/v1/auth/login                     (đăng nhập giả lập, phát hành JWT)
 *   /api/v1/internal/**                    (yêu cầu header X-Internal-Api-Key)
 * Dữ liệu nằm trong bộ nhớ, khởi động lại là về mặc định.
 */
import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import {
  CATEGORIES,
  borrows,
  hourlyReads,
  parseGranularity,
  seriesOf,
  last12Months,
  monthKeyVN,
  users,
  vipOrders,
  type MockUser,
  type Role,
  type Status,
  type Tier,
} from './data';

const PORT = Number(process.env.PORT ?? 4100);
// Khóa RS256 do User Service giữ (ký JWT) và public key để introspection verify (hợp đồng co_che_xac_thuc).
const readPem = (p: string) => readFileSync(isAbsolute(p) ? p : resolve(process.cwd(), p), 'utf8');
const PRIVATE_KEY = readPem(process.env.JWT_PRIVATE_KEY_PATH ?? '../backend/test/fixtures/dev-user-access-private.pem');
const PUBLIC_KEY = readPem(process.env.JWT_PUBLIC_KEY_PATH ?? '../backend/test/fixtures/dev-user-access-public.pem');
const JWT_ISSUER = process.env.JWT_ISSUER ?? 'urn:library:user-service';
const JWT_AUDIENCE = process.env.JWT_AUDIENCE ?? 'library-api';
const JWT_KID = process.env.JWT_KID ?? 'user-access-v1';
// Khóa Admin dùng khi gọi sang User Service (chiều ADMIN -> USER).
const ADMIN_TO_USER_KEY = process.env.ADMIN_TO_USER_KEY ?? process.env.INTERNAL_API_KEY ?? 'dev-internal-key';

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: false })); // introspection nhận form-urlencoded
app.use((req, _res, next) => {
  console.log(`${new Date().toISOString().slice(11, 19)} ${req.method} ${req.originalUrl}`);
  next();
});

const sessions = new Map<string, number>(); // jti -> userId
const chaos = { groups: new Set<string>(), failRevoke: false, lastAdmin: false };
// Ảnh chụp dữ liệu ban đầu để POST /__mock/reset khôi phục (dùng cho kiểm thử)
const snapshot = structuredClone({ users, borrows, vipOrders });

const publicUser = ({ password: _p, createdAt: _c, ...u }: MockUser) => u;
const fail = (res: Response, status: number, errorCode: string, message: string) =>
  res.status(status).json({ success: false, errorCode, message });

function revokeSessions(userId: number): number {
  let n = 0;
  for (const [jti, uid] of sessions) {
    if (uid === userId) {
      sessions.delete(jti);
      n++;
    }
  }
  return n;
}

const activeAdmins = () => users.filter((u) => u.role === 'ADMIN' && u.status === 'ACTIVE').length;
const isLastAdmin = (u: MockUser) => u.role === 'ADMIN' && u.status === 'ACTIVE' && (chaos.lastAdmin || activeAdmins() <= 1);

// ---------------------------------------------------------------- Auth
app.post('/api/v1/auth/login', (req, res) => {
  const { username, password } = req.body ?? {};
  const user = users.find((u) => u.username === username);
  if (!user || user.password !== password) return fail(res, 401, 'INVALID_CREDENTIALS', 'Sai tên đăng nhập hoặc mật khẩu');
  if (user.status !== 'ACTIVE') return fail(res, 403, 'ACCOUNT_NOT_ACTIVE', 'Tài khoản đã bị khóa hoặc đã bị xóa');
  const sid = randomUUID();
  sessions.set(sid, user.id);
  // RS256; KHÔNG đưa role vào JWT (role lấy qua introspection). sid = định danh phiên.
  const accessToken = jwt.sign({ sid }, PRIVATE_KEY, {
    algorithm: 'RS256',
    header: { alg: 'RS256', typ: 'at+jwt', kid: JWT_KID },
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    subject: String(user.id),
    expiresIn: '1h',
  });
  res.json({
    success: true,
    data: { accessToken, expiresIn: 8 * 3600, user: { id: user.id, username: user.username, fullName: user.fullName, role: user.role } },
  });
});

// ------------------------------------------------------- Internal APIs
const internal = express.Router();
internal.use((req: Request, res: Response, next: NextFunction) => {
  // Chiều gọi ADMIN -> USER dùng khóa riêng ADMIN_TO_USER_KEY.
  if (req.header('x-internal-api-key') !== ADMIN_TO_USER_KEY) return fail(res, 401, 'INTERNAL_KEY_INVALID', 'Thiếu hoặc sai khóa xác thực nội bộ');
  next();
});
const chaosGuard = (group: string) => (_req: Request, res: Response, next: NextFunction) =>
  chaos.groups.has(group) ? fail(res, 503, 'MOCK_FAILURE', `Giả lập lỗi nhóm ${group}`) : next();

const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

internal.get('/users', (req, res) => {
  const page = Math.max(1, Number(req.query.page ?? 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
  const kw = norm(String(req.query.keyword ?? '').trim());
  const tier = req.query.membershipTier as Tier | undefined;
  const filtered = users.filter(
    (u) =>
      (!tier || u.membershipTier === tier) &&
      (!kw || [u.username, u.email, u.fullName].some((f) => norm(f).includes(kw))),
  );
  res.json({
    success: true,
    data: filtered.slice((page - 1) * limit, page * limit).map(publicUser),
    pagination: { page, limit, total: filtered.length },
  });
});

internal.get('/users/:id', (req, res) => {
  const u = users.find((x) => x.id === Number(req.params.id));
  if (!u) return fail(res, 404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
  res.json({ success: true, data: publicUser(u) });
});

internal.patch('/users/:id/role', (req, res) => {
  const u = users.find((x) => x.id === Number(req.params.id));
  if (!u) return fail(res, 404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
  const role = req.body?.role as Role;
  if (!['READER', 'LIBRARIAN', 'ADMIN'].includes(role)) return fail(res, 400, 'ROLE_INVALID', 'Role không hợp lệ');
  if (u.role === 'ADMIN' && role !== 'ADMIN' && isLastAdmin(u)) return fail(res, 409, 'LAST_ADMIN', 'Admin cuối cùng');
  if (chaos.failRevoke) return fail(res, 503, 'SESSION_REVOKE_FAILED', 'Không thu hồi được phiên');
  const oldRole = u.role;
  u.role = role;
  res.json({ success: true, data: { oldRole, newRole: role, revokedSessions: revokeSessions(u.id) } });
});

internal.patch('/users/:id/status', (req, res) => {
  const u = users.find((x) => x.id === Number(req.params.id));
  if (!u) return fail(res, 404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
  const status = req.body?.status as Status;
  if (!['ACTIVE', 'BANNED', 'DELETED'].includes(status)) return fail(res, 400, 'STATUS_INVALID', 'Trạng thái không hợp lệ');
  const leaving = status !== 'ACTIVE';
  if (leaving && isLastAdmin(u)) return fail(res, 409, 'LAST_ADMIN', 'Admin cuối cùng');
  if (leaving && chaos.failRevoke) return fail(res, 503, 'SESSION_REVOKE_FAILED', 'Không thu hồi được phiên');
  const oldStatus = u.status;
  u.status = status;
  res.json({ success: true, data: { oldStatus, newStatus: status, revokedSessions: leaving ? revokeSessions(u.id) : 0 } });
});

internal.patch('/users/:id/membership', (req, res) => {
  const u = users.find((x) => x.id === Number(req.params.id));
  if (!u) return fail(res, 404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
  const tier = req.body?.membershipTier as Tier;
  if (!['FREE', 'VIP'].includes(tier)) return fail(res, 400, 'TIER_INVALID', 'Hạng không hợp lệ');
  const oldTier = u.membershipTier;
  u.membershipTier = tier;
  u.vipExpiredAt = tier === 'VIP' ? (req.body?.vipExpiredAt ?? null) : null;
  res.json({ success: true, data: { oldTier, newTier: tier, vipExpiredAt: u.vipExpiredAt } });
});

// RFC 7662: nhận form-urlencoded, trả về trực tiếp (không envelope), kèm roles hiện tại.
internal.post('/oauth2/introspect', (req, res) => {
  const token = String(req.body?.token ?? '');
  try {
    const p = jwt.verify(token, PUBLIC_KEY, {
      algorithms: ['RS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    }) as jwt.JwtPayload;
    const user = users.find((u) => u.id === Number(p.sub));
    const active = !!user && user.status === 'ACTIVE' && sessions.has(String(p.sid));
    if (!active || !user) return res.json({ active: false });
    res.json({
      active: true,
      sub: String(user.id),
      sid: String(p.sid),
      token_type: 'access_token',
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      exp: p.exp,
      iat: p.iat,
      roles: [user.role], // roles hiện tại lấy từ database, không từ JWT
    });
  } catch {
    res.json({ active: false });
  }
});

internal.get('/borrows/unreturned-count', (req, res) => {
  const userId = Number(req.query.userId);
  const count = borrows.filter((b) => b.userId === userId && b.status !== 'RETURNED').length;
  res.json({ success: true, data: { count } });
});

// ------------------------------------------------------------ Stats
const inRange = (iso: string, from: Date, to: Date) => {
  const t = new Date(iso).getTime();
  return t >= from.getTime() && t <= to.getTime();
};
const rangeOf = (req: Request) => ({ from: new Date(String(req.query.from)), to: new Date(String(req.query.to)) });

internal.get('/stats/users', chaosGuard('users'), (req, res) => {
  const { from, to } = rangeOf(req);
  const g = parseGranularity(req.query.granularity);
  const live = users.filter((u) => u.status !== 'DELETED');
  const members = live.filter((u) => u.role === 'READER');
  const vip = members.filter((u) => u.membershipTier === 'VIP');
  const now = Date.now();
  const byMonth = new Map<string, number>();
  for (const u of live) byMonth.set(monthKeyVN(u.createdAt), (byMonth.get(monthKeyVN(u.createdAt)) ?? 0) + 1);
  res.json({
    success: true,
    data: {
      total: live.length,
      byStatus: { ACTIVE: live.filter((u) => u.status === 'ACTIVE').length, BANNED: live.filter((u) => u.status === 'BANNED').length },
      byRole: {
        READER: members.length,
        LIBRARIAN: live.filter((u) => u.role === 'LIBRARIAN').length,
        ADMIN: live.filter((u) => u.role === 'ADMIN').length,
      },
      newByMonth: last12Months().map((month) => ({ month, count: byMonth.get(month) ?? 0 })),
      newSeries: seriesOf(live, (u) => Date.parse(u.createdAt), from, to, g, () => ({ count: 1 }), { count: 0 }),
      free: members.length - vip.length,
      vip: vip.length,
      vipActive: vip.filter((u) => u.vipExpiredAt && new Date(u.vipExpiredAt).getTime() > now).length,
      vipExpired: vip.filter((u) => !u.vipExpiredAt || new Date(u.vipExpiredAt).getTime() <= now).length,
    },
  });
});

internal.get('/stats/membership-revenue', chaosGuard('revenue'), (req, res) => {
  const { from, to } = rangeOf(req);
  const inPeriod = vipOrders.filter((o) => inRange(o.paidAt, from, to));
  const byMonth = new Map<string, { vip: number; purchases: number }>();
  for (const o of vipOrders) {
    const k = monthKeyVN(o.paidAt);
    const cur = byMonth.get(k) ?? { vip: 0, purchases: 0 };
    byMonth.set(k, { vip: cur.vip + o.amount, purchases: cur.purchases + 1 });
  }
  res.json({
    success: true,
    data: {
      total: inPeriod.reduce((s, o) => s + o.amount, 0),
      purchases: inPeriod.length,
      byMonth: last12Months().map((month) => ({ month, ...(byMonth.get(month) ?? { vip: 0, purchases: 0 }) })),
      series: seriesOf(vipOrders, (o) => Date.parse(o.paidAt), from, to, parseGranularity(req.query.granularity), (o) => ({ vip: o.amount, purchases: 1 }), { vip: 0, purchases: 0 }),
    },
  });
});

internal.get('/stats/books', chaosGuard('books'), (_req, res) => {
  const totalTitles = CATEGORIES.reduce((s, [, n]) => s + n, 0);
  const totalCopies = totalTitles * 3 + 17;
  const borrowedCopies = borrows.filter((b) => b.status !== 'RETURNED').length + 24;
  res.json({
    success: true,
    data: {
      totalTitles,
      totalCopies,
      availableCopies: totalCopies - borrowedCopies,
      borrowedCopies,
      byCategory: CATEGORIES.map(([category, count]) => ({ category, count })),
    },
  });
});

internal.get('/stats/reads', chaosGuard('reads'), (req, res) => {
  const { from, to } = rangeOf(req);
  const sel = hourlyReads.filter((h) => h.at >= from.getTime() && h.at <= to.getTime());
  const free = sel.reduce((s, d) => s + d.free, 0);
  const vip = sel.reduce((s, d) => s + d.vip, 0);
  const byMonth = new Map<string, { free: number; vip: number }>();
  for (const d of hourlyReads) {
    const k = monthKeyVN(d.at);
    const cur = byMonth.get(k) ?? { free: 0, vip: 0 };
    byMonth.set(k, { free: cur.free + d.free, vip: cur.vip + d.vip });
  }
  res.json({
    success: true,
    data: {
      total: free + vip,
      byMemberTier: { FREE: free, VIP: vip },
      byMonth: last12Months().map((month) => ({ month, ...(byMonth.get(month) ?? { free: 0, vip: 0 }) })),
      series: seriesOf(hourlyReads, (h) => h.at, from, to, parseGranularity(req.query.granularity), (h) => ({ free: h.free, vip: h.vip }), { free: 0, vip: 0 }),
    },
  });
});

internal.get('/stats/borrows', chaosGuard('borrows'), (req, res) => {
  const { from, to } = rangeOf(req);
  const byMonth = new Map<string, number>();
  for (const b of borrows) byMonth.set(monthKeyVN(b.createdAt), (byMonth.get(monthKeyVN(b.createdAt)) ?? 0) + 1);
  res.json({
    success: true,
    data: {
      totalTickets: borrows.length,
      unreturned: borrows.filter((b) => b.status !== 'RETURNED').length,
      overdue: borrows.filter((b) => b.status === 'OVERDUE').length,
      unpaidFine: borrows.reduce((s, b) => s + b.fine, 0),
      byMonth: last12Months().map((month) => ({ month, count: byMonth.get(month) ?? 0 })),
      series: seriesOf(borrows, (b) => Date.parse(b.createdAt), from, to, parseGranularity(req.query.granularity), () => ({ count: 1 }), { count: 0 }),
    },
  });
});

app.use('/api/v1/internal', internal);

// ---------------------------------------------------- Công cụ demo lỗi
// POST /__mock/chaos {"groups":["reads","borrows"],"failRevoke":false}  -> giả lập service lỗi để xem trạng thái "Không tải được"
const chaosState = () => ({ groups: [...chaos.groups], failRevoke: chaos.failRevoke, lastAdmin: chaos.lastAdmin });
app.get('/__mock/chaos', (_req, res) => res.json(chaosState()));
app.post('/__mock/chaos', (req, res) => {
  chaos.groups = new Set<string>(Array.isArray(req.body?.groups) ? req.body.groups : []);
  chaos.failRevoke = !!req.body?.failRevoke;
  chaos.lastAdmin = !!req.body?.lastAdmin; // giả lập "Admin cuối cùng" (xung đột đồng thời)
  res.json(chaosState());
});
// Khôi phục toàn bộ dữ liệu về mặc định, xóa phiên và tắt giả lập lỗi
app.post('/__mock/reset', (_req, res) => {
  const fresh = structuredClone(snapshot);
  users.splice(0, users.length, ...fresh.users);
  borrows.splice(0, borrows.length, ...fresh.borrows);
  vipOrders.splice(0, vipOrders.length, ...fresh.vipOrders);
  sessions.clear();
  chaos.groups = new Set();
  chaos.failRevoke = false;
  chaos.lastAdmin = false;
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Mock User/Book/Borrow Service chạy tại http://localhost:${PORT}`);
  console.log('Tài khoản thử: admin / Admin@123  (ADMIN)   |   khoa.tran / Admin@123 (ADMIN)');
});
