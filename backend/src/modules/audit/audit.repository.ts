import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { getPool } from '../../db/pool';
import type { AuditEntry, AuditListQuery, AuditLogDto } from './audit.types';

type Queryable = Pick<Pool | PoolConnection, 'query'>;

interface AuditRow extends RowDataPacket {
  Id: number;
  UserId: number;
  Action: string;
  Timestamp: Date;
  IpAddress: string | null;
  Details: string | null;
}

const toDto = (r: AuditRow): AuditLogDto => ({
  id: r.Id,
  userId: r.UserId,
  action: r.Action,
  timestamp: new Date(r.Timestamp).toISOString(),
  ipAddress: r.IpAddress,
  details: r.Details,
});

/** AuditLogs chỉ có INSERT và SELECT: không có hàm sửa hoặc xóa. */
export const auditRepository = {
  async insert(entry: AuditEntry, db: Queryable = getPool()): Promise<number> {
    const [res] = await db.query(
      'INSERT INTO AuditLogs (UserId, Action, `Timestamp`, IpAddress, Details) VALUES (?, ?, UTC_TIMESTAMP(6), ?, ?)',
      [entry.userId, entry.action, entry.ipAddress, entry.details],
    );
    return (res as { insertId: number }).insertId;
  },

  async list(q: AuditListQuery): Promise<{ items: AuditLogDto[]; total: number }> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.action) {
      where.push('Action = ?');
      params.push(q.action);
    }
    if (q.userId !== undefined) {
      where.push('UserId = ?');
      params.push(q.userId);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const db = getPool();

    const [countRows] = await db.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM AuditLogs ${clause}`, params);
    const [rows] = await db.query<AuditRow[]>(
      `SELECT Id, UserId, Action, \`Timestamp\`, IpAddress, Details
         FROM AuditLogs ${clause}
        ORDER BY \`Timestamp\` DESC, Id DESC
        LIMIT ? OFFSET ?`,
      [...params, q.limit, (q.page - 1) * q.limit],
    );
    return { items: rows.map(toDto), total: Number(countRows[0]?.total ?? 0) };
  },
};
