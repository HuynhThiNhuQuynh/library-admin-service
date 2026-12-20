/**
 * Kiểm thử API end-to-end: Express thật + mock User/Book/Borrow Service chạy tiến trình riêng.
 * Hai repository dùng MySQL được thay bằng bản trong bộ nhớ (môi trường test không có MySQL).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, Errors } from '../src/common/errors';

const audit: any[] = [];
const state = { failAudit: false };

vi.mock('../src/db/pool', () => ({
  pingDb: async () => true,
  closePool: async () => {},
  getPool: () => ({}),
  withTransaction: async (fn: any) => fn({}),
}));

vi.mock('../src/modules/audit/audit.repository', () => ({
  auditRepository: {
    insert: async (e: any) => {
      if (state.failAudit) throw new Error('db down');
      audit.unshift({ id: audit.length + 1, ...e, timestamp: new Date().toISOString() });
      return audit.length;
    },
    list: async (q: any) => {
      const rows = audit.filter((a) => (!q.action || a.action === q.action) && (q.userId === undefined || a.userId === q.userId));
      return { items: rows.slice((q.page - 1) * q.limit, q.page * q.limit), total: rows.length };
    },
  },
}));

const pkgs: any[] = [];
const resetPackages = () => {
  pkgs.length = 0;
  pkgs.push(
    { id: 1, membershipTier: 'FREE', packageName: 'Gói miễn phí', price: 0, durationDays: null, maxBorrowBooks: 2, maxBorrowDays: 14, depositDiscountPercent: 0, freeEbookPreviewPercent: 10, overdueFinePerDay: 5000, updatedAt: '2026-12-01T09:00:00.000Z', updatedBy: null, version: 1 },
    { id: 2, membershipTier: 'VIP', packageName: 'Gói VIP', price: 99000, durationDays: 30, maxBorrowBooks: 5, maxBorrowDays: 30, depositDiscountPercent: 50, freeEbookPreviewPercent: 100, overdueFinePerDay: 5000, updatedAt: '2026-12-01T09:00:00.000Z', updatedBy: null, version: 1 },
  );
};
vi.mock('../src/modules/packages/package.repository', () => ({
  packageRepository: {
    findAll: async () => pkgs.map((p) => ({ ...p })),
    findByTier: async (t: string) => ({ ...pkgs.find((p) => p.membershipTier === t) }),
    updateWithAudit: async (tier: string, version: number, fields: any, admin: any) => {
      const cur = pkgs.find((p) => p.membershipTier === tier)!;
      if (cur.version !== version) throw new AppError(409, 'VERSION_CONFLICT', 'Cấu hình đã được người khác thay đổi, vui lòng tải lại', { data: { ...cur } });
      const changes = Object.entries(fields).filter(([k, v]) => cur[k] !== v).map(([field, newValue]) => ({ field, oldValue: cur[field], newValue }));
      if (!changes.length) return { version: cur.version, changes: [] };
      if (state.failAudit) throw new Error('audit insert failed');
      for (const c of changes) cur[c.field] = c.newValue;
      cur.version += 1;
      cur.updatedBy = admin.id;
      audit.unshift({ id: audit.length + 1, userId: admin.id, action: 'CONFIG_CHANGED', ipAddress: admin.ip, timestamp: new Date().toISOString(), details: `MembershipTier=${tier}; ` + changes.map((c) => `${c.field}=${c.oldValue}->${c.newValue}`).join('; ') });
      return { version: cur.version, changes };
    },
  },
}));

let mock: ChildProcess;
let app: import('express').Express;
let adminToken = '';

async function waitForMock() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch('http://127.0.0.1:4199/__mock/chaos');
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('mock-services không khởi động được');
}

const mockApi = (path: string, init?: RequestInit) =>
  fetch(`http://127.0.0.1:4199${path}`, { headers: { 'Content-Type': 'application/json', 'X-Internal-Api-Key': 'test-internal-key' }, ...init });
const login = async (username: string, password: string) => {
  const r = await fetch('http://127.0.0.1:4199/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
  return ((await r.json()) as any).data.accessToken as string;
};
const setChaos = (body: object) => mockApi('/__mock/chaos', { method: 'POST', body: JSON.stringify(body) });

beforeAll(async () => {
  mock = spawn(process.execPath, ['--import', 'tsx', '../mock-services/src/index.ts'], {
    env: {
      ...process.env,
      PORT: '4199',
      JWT_PRIVATE_KEY_PATH: 'test/fixtures/dev-user-access-private.pem',
      JWT_PUBLIC_KEY_PATH: 'test/fixtures/dev-user-access-public.pem',
      ADMIN_TO_USER_KEY: 'test-internal-key',
    },
    stdio: 'ignore',
  });
  await waitForMock();
  const { createApp } = await import('../src/app');
  app = createApp();
}, 40_000);

afterAll(() => {
  mock?.kill();
});

beforeEach(async () => {
  audit.length = 0;
  state.failAudit = false;
  resetPackages();
  await mockApi('/__mock/reset', { method: 'POST' });
  adminToken = await login('admin', 'Admin@123');
});

const A = () => ({ Authorization: `Bearer ${adminToken}` });
const api = () => request(app);

describe('Xác thực và phân quyền', () => {
  it('không có token -> 401 TOKEN_INVALID', async () => {
    const r = await api().get('/api/v1/admin/users');
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ success: false, errorCode: 'TOKEN_INVALID' });
  });
  it('token rác -> 401', async () => {
    expect((await api().get('/api/v1/admin/users').set('Authorization', 'Bearer abc.def.ghi')).status).toBe(401);
  });
  it('Role khác ADMIN -> 403 FORBIDDEN', async () => {
    const users = await (await mockApi('/api/v1/internal/users?limit=100')).json() as any;
    const librarian = users.data.find((u: any) => u.role === 'LIBRARIAN');
    const res = await fetch('http://127.0.0.1:4199/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: librarian.username, password: 'User@123' }) });
    const token = ((await res.json()) as any).data.accessToken;
    const r = await api().get('/api/v1/admin/users').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(403);
    expect(r.body.errorCode).toBe('FORBIDDEN');
  });
  it('GET /packages/VIP với X-Internal-Api-Key đúng -> 200; sai/thiếu -> 401 INTERNAL_KEY_INVALID', async () => {
    const ok = await api().get('/api/v1/admin/packages/VIP').set('X-Internal-Api-Key', 'test-internal-key');
    expect(ok.status).toBe(200);
    expect(ok.body.data.membershipTier).toBe('VIP');
    const bad = await api().get('/api/v1/admin/packages/VIP').set('X-Internal-Api-Key', 'sai');
    expect(bad.status).toBe(401);
    expect(bad.body.errorCode).toBe('INTERNAL_KEY_INVALID');
    expect((await api().get('/api/v1/admin/packages/VIP')).body.errorCode).toBe('INTERNAL_KEY_INVALID');
  });
  it('khóa nội bộ không dùng được cho PUT (chỉ Admin)', async () => {
    const r = await api().put('/api/v1/admin/packages/VIP').set('X-Internal-Api-Key', 'test-internal-key').send({ version: 1, price: 1 });
    expect(r.status).toBe(401);
  });
});

describe('UC-14 Quản lý người dùng', () => {
  it('danh sách có phân trang, tìm không dấu và lọc hạng', async () => {
    const r = await api().get('/api/v1/admin/users?page=1&limit=5').set(A());
    expect(r.status).toBe(200);
    expect(r.body.data).toHaveLength(5);
    expect(r.body.pagination).toMatchObject({ page: 1, limit: 5 });
    const vip = await api().get('/api/v1/admin/users?membershipTier=VIP&limit=100').set(A());
    expect(vip.body.data.length).toBeGreaterThan(0);
    expect(vip.body.data.every((u: any) => u.membershipTier === 'VIP')).toBe(true);
    const kw = await api().get('/api/v1/admin/users?keyword=quan%20tri').set(A());
    expect(kw.body.data.some((u: any) => u.username === 'admin')).toBe(true);
    expect((await api().get('/api/v1/admin/users?keyword=zzzkhongco').set(A())).body.data).toEqual([]);
  });
  it('tham số sai -> 400 với đúng errorCode', async () => {
    expect((await api().get('/api/v1/admin/users?page=0').set(A())).body.errorCode).toBe('PAGINATION_INVALID');
    expect((await api().get('/api/v1/admin/users?limit=101').set(A())).body.errorCode).toBe('PAGINATION_INVALID');
    expect((await api().get('/api/v1/admin/users?membershipTier=GOLD').set(A())).body.errorCode).toBe('TIER_INVALID');
  });
  it('chi tiết: 200 và 404 USER_NOT_FOUND', async () => {
    expect((await api().get('/api/v1/admin/users/1').set(A())).body.data.username).toBe('admin');
    const nf = await api().get('/api/v1/admin/users/99999').set(A());
    expect(nf.status).toBe(404);
    expect(nf.body.errorCode).toBe('USER_NOT_FOUND');
  });
  it('roles', async () => {
    expect((await api().get('/api/v1/admin/roles').set(A())).body.data).toEqual(['READER', 'LIBRARIAN', 'ADMIN']);
  });

  it('đổi vai trò: ghi ROLE_CHANGED và thu hồi phiên của người bị đổi', async () => {
    const target = await login('khoa.tran', 'Admin@123');
    const r = await api().put('/api/v1/admin/users/2/role').set(A()).send({ role: 'LIBRARIAN' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ userId: 2, oldRole: 'ADMIN', newRole: 'LIBRARIAN', revokedSessions: 1 });
    expect(audit[0]).toMatchObject({ action: 'ROLE_CHANGED', userId: 1, details: 'TargetUserId=2; OldRole=ADMIN; NewRole=LIBRARIAN' });
    // JWT cũ của người bị đổi phải mất hiệu lực ngay (force logout)
    expect((await api().get('/api/v1/admin/users').set('Authorization', `Bearer ${target}`)).status).toBe(401);
  });
  it('Admin tự đổi vai trò/khóa/xóa chính mình -> 403 SELF_OPERATION', async () => {
    for (const [m, p, b] of [['put', '/role', { role: 'READER' }], ['post', '/lock', { reason: 'x' }], ['delete', '', undefined]] as const) {
      const r = await (api() as any)[m](`/api/v1/admin/users/1${p}`).set(A()).send(b);
      expect(r.status).toBe(403);
      expect(r.body.errorCode).toBe('SELF_OPERATION');
    }
    expect(audit).toHaveLength(0);
  });
  it('role không hợp lệ -> 400 ROLE_INVALID', async () => {
    expect((await api().put('/api/v1/admin/users/2/role').set(A()).send({ role: 'ROOT' })).body.errorCode).toBe('ROLE_INVALID');
  });
  it('Admin cuối cùng -> 409 LAST_ADMIN (User Service kiểm tra nguyên tử), không ghi audit', async () => {
    await setChaos({ lastAdmin: true }); // giả lập hai Admin hạ quyền nhau cùng lúc
    const role = await api().put('/api/v1/admin/users/2/role').set(A()).send({ role: 'READER' });
    expect(role.status).toBe(409);
    expect(role.body).toMatchObject({ errorCode: 'LAST_ADMIN', message: 'Không thể thao tác trên Admin cuối cùng của hệ thống' });
    expect((await api().post('/api/v1/admin/users/2/lock').set(A()).send({ reason: 'x' })).body.errorCode).toBe('LAST_ADMIN');
    expect((await api().delete('/api/v1/admin/users/2').set(A())).body.errorCode).toBe('LAST_ADMIN');
    expect(audit).toHaveLength(0);
    expect((await api().get('/api/v1/admin/users/2').set(A())).body.data).toMatchObject({ role: 'ADMIN', status: 'ACTIVE' });
  });

  it('khóa / mở khóa: ghi audit và buộc đăng xuất', async () => {
    const users = ((await (await mockApi('/api/v1/internal/users?limit=100')).json()) as any).data;
    const reader = users.find((u: any) => u.role === 'READER' && u.status === 'ACTIVE');
    const noReason = await api().post(`/api/v1/admin/users/${reader.id}/lock`).set(A()).send({ reason: '  ' });
    expect(noReason.body.errorCode).toBe('REASON_REQUIRED');
    const lock = await api().post(`/api/v1/admin/users/${reader.id}/lock`).set(A()).send({ reason: 'Vi phạm nội quy' });
    expect(lock.status).toBe(200);
    expect(lock.body.data).toMatchObject({ oldStatus: 'ACTIVE', newStatus: 'BANNED' });
    expect(audit[0]).toMatchObject({ action: 'ACCOUNT_BANNED', details: `TargetUserId=${reader.id}; Reason=Vi phạm nội quy` });
    expect((await api().post(`/api/v1/admin/users/${reader.id}/lock`).set(A()).send({ reason: 'again' })).body.errorCode).toBe('STATUS_CONFLICT');
    const unlock = await api().post(`/api/v1/admin/users/${reader.id}/unlock`).set(A()).send({ reason: 'Đã xử lý' });
    expect(unlock.status).toBe(200);
    expect(audit[0].action).toBe('ACCOUNT_UNBANNED');
    expect((await api().post(`/api/v1/admin/users/${reader.id}/unlock`).set(A()).send({ reason: 'x' })).body.errorCode).toBe('STATUS_CONFLICT');
  });

  it('không thu hồi được phiên -> 503 SESSION_REVOKE_FAILED, trạng thái giữ nguyên, không ghi audit', async () => {
    await setChaos({ failRevoke: true });
    const r = await api().post('/api/v1/admin/users/10/lock').set(A()).send({ reason: 'x' });
    expect(r.status).toBe(503);
    expect(r.body.errorCode).toBe('SESSION_REVOKE_FAILED');
    expect(audit).toHaveLength(0);
    expect(((await api().get('/api/v1/admin/users/10').set(A())).body.data.status)).toBe('ACTIVE');
  });

  it('ghi AuditLogs lỗi -> hoàn tác UserDB và trả 503 AUDIT_WRITE_FAILED', async () => {
    state.failAudit = true;
    const before = (await api().get('/api/v1/admin/users/10').set(A())).body.data;
    const r = await api().put('/api/v1/admin/users/10/membership').set(A()).send({ membershipTier: before.membershipTier === 'VIP' ? 'FREE' : 'VIP', reason: 'thử' });
    expect(r.status).toBe(503);
    expect(r.body.errorCode).toBe('AUDIT_WRITE_FAILED');
    const after = (await api().get('/api/v1/admin/users/10').set(A())).body.data;
    expect(after.membershipTier).toBe(before.membershipTier);
    expect(after.vipExpiredAt).toBe(before.vipExpiredAt);
  }, 30_000);

  it('đổi hạng thành viên: nâng VIP (mặc định lấy DurationDays của gói), hạ FREE, các lỗi', async () => {
    const list = ((await (await mockApi('/api/v1/internal/users?limit=100')).json()) as any).data;
    const freeReader = list.find((u: any) => u.role === 'READER' && u.status === 'ACTIVE' && u.membershipTier === 'FREE');
    const base = `/api/v1/admin/users/${freeReader.id}/membership`;

    expect((await api().put(base).set(A()).send({ membershipTier: 'GOLD', reason: 'x' })).body.errorCode).toBe('TIER_INVALID');
    expect((await api().put(base).set(A()).send({ membershipTier: 'VIP', durationDays: 400, reason: 'x' })).body.errorCode).toBe('DURATION_INVALID');
    expect((await api().put(base).set(A()).send({ membershipTier: 'VIP', durationDays: 30 })).body.errorCode).toBe('REASON_REQUIRED');
    const same = await api().put(base).set(A()).send({ membershipTier: 'FREE', reason: 'x' });
    expect(same.status).toBe(409);
    expect(same.body).toMatchObject({ errorCode: 'TIER_UNCHANGED', message: 'Tài khoản đã ở hạng FREE' });

    const before = Date.now();
    const up = await api().put(base).set(A()).send({ membershipTier: 'VIP', reason: 'Tặng gói VIP khuyến mãi' });
    expect(up.status).toBe(200);
    expect(up.body.data).toMatchObject({ oldTier: 'FREE', newTier: 'VIP' });
    const days = (new Date(up.body.data.vipExpiredAt).getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    expect(audit[0].details).toBe(`TargetUserId=${freeReader.id}; OldTier=FREE; NewTier=VIP; DurationDays=30; Reason=Tặng gói VIP khuyến mãi`);

    const down = await api().put(base).set(A()).send({ membershipTier: 'FREE', reason: 'Hết hợp đồng', durationDays: 5 });
    expect(down.body.data).toMatchObject({ oldTier: 'VIP', newTier: 'FREE', vipExpiredAt: null });
    expect(audit[0].details).toBe(`TargetUserId=${freeReader.id}; OldTier=VIP; NewTier=FREE; Reason=Hết hợp đồng`);

    const notReader = await api().put('/api/v1/admin/users/3/membership').set(A()).send({ membershipTier: 'VIP', reason: 'x' });
    expect(notReader.status).toBe(409);
    expect(notReader.body.errorCode).toBe('MEMBERSHIP_NOT_ALLOWED');
  });

  it('xóa mềm: 409 HAS_UNRETURNED_BORROWS khi còn phiếu; thành công khi hết phiếu', async () => {
    const list = ((await (await mockApi('/api/v1/internal/users?limit=100')).json()) as any).data;
    const readers = list.filter((u: any) => u.role === 'READER' && u.status !== 'DELETED');
    let blocked: any, free: any;
    for (const u of readers) {
      const c = ((await (await mockApi(`/api/v1/internal/borrows/unreturned-count?userId=${u.id}`)).json()) as any).data.count;
      if (c > 0 && !blocked) blocked = { u, c };
      if (c === 0 && !free) free = u;
    }
    const r = await api().delete(`/api/v1/admin/users/${blocked.u.id}`).set(A());
    expect(r.status).toBe(409);
    expect(r.body.errorCode).toBe('HAS_UNRETURNED_BORROWS');
    expect(r.body.message).toBe(`Không thể xóa do người dùng còn ${blocked.c} phiếu mượn chưa trả`);
    const ok = await api().delete(`/api/v1/admin/users/${free.id}`).set(A());
    expect(ok.status).toBe(200);
    expect(ok.body.data.newStatus).toBe('DELETED');
    expect(audit[0]).toMatchObject({ action: 'ACCOUNT_DELETED', details: `TargetUserId=${free.id}` });
    expect((await api().get(`/api/v1/admin/users/${free.id}`).set(A())).body.data.status).toBe('DELETED');
  });
});

describe('UC-15 Gói thành viên', () => {
  it('xem danh sách và chi tiết; hạng lạ -> 404 PACKAGE_NOT_FOUND', async () => {
    const list = await api().get('/api/v1/admin/packages').set(A());
    expect(list.body.data.map((p: any) => p.membershipTier)).toEqual(['FREE', 'VIP']);
    expect((await api().get('/api/v1/admin/packages/GOLD').set(A())).status).toBe(404);
  });
  it('cập nhật: tăng version, trả danh sách thay đổi, ghi CONFIG_CHANGED', async () => {
    const r = await api().put('/api/v1/admin/packages/VIP').set(A()).send({ version: 1, price: 120000, maxBorrowDays: 45 });
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({
      membershipTier: 'VIP',
      version: 2,
      changes: [
        { field: 'price', oldValue: 99000, newValue: 120000 },
        { field: 'maxBorrowDays', oldValue: 30, newValue: 45 },
      ],
    });
    expect(audit[0]).toMatchObject({ action: 'CONFIG_CHANGED', details: 'MembershipTier=VIP; price=99000->120000; maxBorrowDays=30->45' });
  });
  it('giá trị không đổi -> 200, changes rỗng, không đổi version, không ghi audit', async () => {
    const r = await api().put('/api/v1/admin/packages/VIP').set(A()).send({ version: 1, price: 99000 });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ version: 1, changes: [] });
    expect(audit).toHaveLength(0);
  });
  it('hai Admin sửa cùng lúc -> 409 VERSION_CONFLICT kèm giá trị mới nhất', async () => {
    await api().put('/api/v1/admin/packages/VIP').set(A()).send({ version: 1, price: 100000 });
    const r = await api().put('/api/v1/admin/packages/VIP').set(A()).send({ version: 1, price: 110000 });
    expect(r.status).toBe(409);
    expect(r.body.errorCode).toBe('VERSION_CONFLICT');
    expect(r.body.data).toMatchObject({ version: 2, price: 100000 });
  });
  it('validate: sai -> 400 đúng mã; hạng lạ -> 404; ghi audit lỗi -> 503 CONFIG_SAVE_FAILED', async () => {
    expect((await api().put('/api/v1/admin/packages/VIP').set(A()).send({ version: 1, maxBorrowBooks: -5 })).body).toMatchObject({ errorCode: 'MAX_BOOKS_INVALID', message: 'MaxBorrowBooks phải là số nguyên từ 1 đến 100' });
    expect((await api().put('/api/v1/admin/packages/FREE').set(A()).send({ version: 1, price: 1 })).body.errorCode).toBe('FREE_RULE_VIOLATION');
    expect((await api().put('/api/v1/admin/packages/GOLD').set(A()).send({ version: 1, price: 1 })).status).toBe(404);
    expect((await api().put('/api/v1/admin/packages/VIP').set(A()).send({})).body.errorCode).toBe('BODY_INVALID');
    state.failAudit = true;
    const r = await api().put('/api/v1/admin/packages/VIP').set(A()).send({ version: 1, price: 105000 });
    expect(r.status).toBe(503);
    expect(r.body.errorCode).toBe('CONFIG_SAVE_FAILED');
    expect(pkgs.find((p) => p.membershipTier === 'VIP').price).toBe(99000);
  });
  it('JSON hỏng -> 400 BODY_INVALID', async () => {
    const r = await api().put('/api/v1/admin/packages/VIP').set(A()).set('Content-Type', 'application/json').send('{bad');
    expect(r.status).toBe(400);
    expect(r.body.errorCode).toBe('BODY_INVALID');
  });
});

describe('Audit logs', () => {
  it('lọc, phân trang, config-changes; method khác GET -> 405', async () => {
    await api().put('/api/v1/admin/packages/VIP').set(A()).send({ version: 1, price: 101000 });
    await api().post('/api/v1/admin/users/10/lock').set(A()).send({ reason: 'abc' });
    const all = await api().get('/api/v1/admin/audit-logs').set(A());
    expect(all.body.pagination).toMatchObject({ page: 1, limit: 20, total: 2, totalPages: 1 });
    expect((await api().get('/api/v1/admin/audit-logs?action=CONFIG_CHANGED').set(A())).body.data).toHaveLength(1);
    expect((await api().get('/api/v1/admin/audit-logs/config-changes').set(A())).body.data[0].action).toBe('CONFIG_CHANGED');
    expect((await api().get('/api/v1/admin/audit-logs?action=NOPE').set(A())).body.errorCode).toBe('ACTION_INVALID');
    expect((await api().get('/api/v1/admin/audit-logs?limit=500').set(A())).body.errorCode).toBe('PAGINATION_INVALID');
    expect((await api().get('/api/v1/admin/audit-logs?userId=abc').set(A())).body.errorCode).toBe('PAGINATION_INVALID');
    for (const m of ['put', 'patch', 'delete', 'post'] as const) {
      const r = await (api() as any)[m]('/api/v1/admin/audit-logs').set(A()).send({});
      expect(r.status).toBe(405);
      expect(r.body.errorCode).toBe('METHOD_NOT_ALLOWED');
    }
  });
});

describe('UC-16 Dashboard', () => {
  it('đủ 6 nhóm, 12 tháng gần nhất, cùng cấu trúc hồ sơ', async () => {
    const r = await api().get('/api/v1/admin/dashboard').set(A());
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, partial: false, period: 'MONTH' });
    expect(Object.values(r.body.sourceStatus).every((s) => s === 'OK')).toBe(true);
    const d = r.body.data;
    expect(d.books.totalCopies).toBe(d.books.availableCopies + d.books.borrowedCopies);
    expect(d.revenue.revenueByMonth).toHaveLength(12);
    expect(d.reads.readsByMonth).toHaveLength(12);
    expect(d.borrows.borrowByMonth).toHaveLength(12);
    expect(d.users.newUsersByMonth).toHaveLength(12);
    expect(d.memberships.vipActive + d.memberships.vipExpired).toBe(d.memberships.vip);
    expect(d.revenue.byTier).toEqual({ FREE: 0, VIP: d.revenue.total });
    expect(d.reads.total).toBe(d.reads.byMemberTier.FREE + d.reads.byMemberTier.VIP);
    expect(new Date(r.body.range.from).getTime()).toBeLessThan(new Date(r.body.range.to).getTime());
  });
  it('period sai -> 400 PERIOD_INVALID; YEAR >= MONTH', async () => {
    expect((await api().get('/api/v1/admin/dashboard?period=CENTURY').set(A())).body.errorCode).toBe('PERIOD_INVALID');
    const m = (await api().get('/api/v1/admin/dashboard?period=MONTH').set(A())).body.data.reads.total;
    const y = (await api().get('/api/v1/admin/dashboard?period=YEAR').set(A())).body.data.reads.total;
    expect(y).toBeGreaterThanOrEqual(m);
  });
  it('có chuỗi theo kỳ: DAY theo giờ, WEEK theo ngày, MONTH theo tuần, YEAR theo tháng; tổng chuỗi = tổng kỳ', async () => {
    const expected: Record<string, [string, number]> = { DAY: ['HOUR', 24], WEEK: ['DAY', 7], YEAR: ['MONTH', 12] };
    for (const [period, [gran, n]] of Object.entries(expected)) {
      const r = await api().get(`/api/v1/admin/dashboard?period=${period}`).set(A());
      expect(r.body.granularity).toBe(gran);
      const d = r.body.data;
      expect(d.revenue.series).toHaveLength(n);
      expect(d.reads.series).toHaveLength(n);
      expect(d.users.series).toHaveLength(n);
      expect(d.borrows.series).toHaveLength(n);
      const sum = (rows: any[], k: string) => rows.reduce((s, x) => s + x[k], 0);
      expect(sum(d.revenue.series, 'vip')).toBe(d.revenue.total);
      expect(sum(d.revenue.series, 'purchases')).toBe(d.revenue.vipPurchases);
      expect(sum(d.reads.series, 'free') + sum(d.reads.series, 'vip')).toBe(d.reads.total);
      expect(sum(d.users.series, 'count')).toBe(d.users.newInPeriod);
      expect(sum(d.borrows.series, 'count')).toBe(d.borrows.newTicketsInPeriod);
    }
    const m = (await api().get('/api/v1/admin/dashboard?period=MONTH').set(A())).body;
    expect(m.granularity).toBe('WEEK');
    expect(m.data.reads.series.length).toBeGreaterThanOrEqual(4);
    expect(m.data.reads.series.length).toBeLessThanOrEqual(6);
  });
  it('chọn ngày xem: kỳ đã qua có range đầy đủ, isCurrent=false; ngày sai -> 400 DATE_INVALID', async () => {
    const r = await api().get('/api/v1/admin/dashboard?period=DAY&date=2026-06-15').set(A());
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ period: 'DAY', anchorDate: '2026-06-15', isCurrent: false });
    expect(r.body.range).toEqual({ from: '2026-06-14T17:00:00.000Z', to: '2026-06-15T16:59:59.999Z' });
    expect(r.body.data.reads.series.every((b: any) => b.future === false)).toBe(true);
    for (const bad of ['2026-02-30', 'abc', '2999-01-01', '1990-01-01']) {
      const e = await api().get(`/api/v1/admin/dashboard?period=DAY&date=${bad}`).set(A());
      expect(e.status).toBe(400);
      expect(e.body.errorCode).toBe('DATE_INVALID');
    }
  });
  it('một nhóm lỗi -> partial, nhóm đó = null (không phải 0)', async () => {
    await setChaos({ groups: ['reads'] });
    const r = await api().get('/api/v1/admin/dashboard').set(A());
    expect(r.status).toBe(200);
    expect(r.body.partial).toBe(true);
    expect(r.body.sourceStatus.reads).toBe('UNAVAILABLE');
    expect(r.body.data.reads).toBeNull();
    expect(r.body.data.books).not.toBeNull();
  });
  it('users lỗi kéo theo memberships; tất cả nguồn lỗi -> 503 DASHBOARD_UNAVAILABLE', async () => {
    await setChaos({ groups: ['users'] });
    const p = await api().get('/api/v1/admin/dashboard').set(A());
    expect(p.body.sourceStatus).toMatchObject({ users: 'UNAVAILABLE', memberships: 'UNAVAILABLE', revenue: 'OK' });
    await setChaos({ groups: ['books', 'users', 'revenue', 'reads', 'borrows'] });
    const all = await api().get('/api/v1/admin/dashboard').set(A());
    expect(all.status).toBe(503);
    expect(all.body.errorCode).toBe('DASHBOARD_UNAVAILABLE');
  }, 30_000);
});

describe('Khác', () => {
  it('đường dẫn lạ -> 404 JSON; /health -> ok', async () => {
    expect((await api().get('/api/v1/admin/nope')).status).toBe(404);
    expect((await api().get('/health')).body.status).toBe('ok');
  });
  void Errors;
});
