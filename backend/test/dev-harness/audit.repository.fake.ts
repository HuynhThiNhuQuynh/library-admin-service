import type { AuditEntry, AuditListQuery, AuditLogDto } from '../../src/modules/audit/audit.types';

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
export const store: AuditLogDto[] = [
  { id: 3, userId: 1, action: 'MEMBERSHIP_CHANGED', timestamp: ago(30), ipAddress: '192.168.1.1', details: 'TargetUserId=4; OldTier=FREE; NewTier=VIP; DurationDays=30; Reason=Tặng gói VIP khuyến mãi' },
  { id: 2, userId: 1, action: 'ACCOUNT_BANNED', timestamp: ago(240), ipAddress: '192.168.1.1', details: 'TargetUserId=3; Reason=Quá hạn trả sách nhiều lần' },
  { id: 1, userId: 1, action: 'CONFIG_CHANGED', timestamp: ago(1500), ipAddress: '192.168.1.1', details: 'MembershipTier=VIP; Price=79000->99000' },
];

export const auditRepository = {
  async insert(e: AuditEntry): Promise<number> {
    const id = Math.max(0, ...store.map((s) => s.id)) + 1;
    store.unshift({ id, userId: e.userId, action: e.action, timestamp: new Date().toISOString(), ipAddress: e.ipAddress, details: e.details });
    return id;
  },
  async list(q: AuditListQuery) {
    const rows = store.filter((a) => (!q.action || a.action === q.action) && (q.userId === undefined || a.userId === q.userId));
    return { items: rows.slice((q.page - 1) * q.limit, q.page * q.limit), total: rows.length };
  },
};
