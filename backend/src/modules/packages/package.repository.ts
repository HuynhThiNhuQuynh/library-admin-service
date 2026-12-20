import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { AppError, Errors } from '../../common/errors';
import { getPool, withTransaction } from '../../db/pool';
import { auditRepository } from '../audit/audit.repository';
import {
  FIELD_COLUMN,
  type PackageChange,
  type PackageDto,
  type PackageUpdateFields,
  type Tier,
  type EditableField,
} from './package.types';

interface PackageRow extends RowDataPacket {
  Id: number;
  MembershipTier: Tier;
  PackageName: string;
  Price: number;
  DurationDays: number | null;
  MaxBorrowBooks: number;
  MaxBorrowDays: number;
  DepositDiscountPercent: number;
  FreeEbookPreviewPercent: number;
  OverdueFinePerDay: number;
  UpdatedAt: Date;
  UpdatedBy: number | null;
  Version: number;
}

const COLUMNS = `Id, MembershipTier, PackageName, Price, DurationDays, MaxBorrowBooks, MaxBorrowDays,
  DepositDiscountPercent, FreeEbookPreviewPercent, OverdueFinePerDay, UpdatedAt, UpdatedBy, Version`;

export const toPackageDto = (r: PackageRow): PackageDto => ({
  id: r.Id,
  membershipTier: r.MembershipTier,
  packageName: r.PackageName,
  price: Number(r.Price),
  durationDays: r.DurationDays,
  maxBorrowBooks: r.MaxBorrowBooks,
  maxBorrowDays: r.MaxBorrowDays,
  depositDiscountPercent: r.DepositDiscountPercent,
  freeEbookPreviewPercent: r.FreeEbookPreviewPercent,
  overdueFinePerDay: Number(r.OverdueFinePerDay),
  updatedAt: new Date(r.UpdatedAt).toISOString(),
  updatedBy: r.UpdatedBy,
  version: r.Version,
});

export interface UpdateResult {
  version: number;
  changes: PackageChange[];
}

const pascal = (f: EditableField) => FIELD_COLUMN[f];

export const packageRepository = {
  async findAll(): Promise<PackageDto[]> {
    const [rows] = await getPool().query<PackageRow[]>(
      `SELECT ${COLUMNS} FROM MembershipPackages ORDER BY FIELD(MembershipTier, 'FREE', 'VIP')`,
    );
    return rows.map(toPackageDto);
  },

  async findByTier(tier: Tier): Promise<PackageDto | null> {
    const [rows] = await getPool().query<PackageRow[]>(
      `SELECT ${COLUMNS} FROM MembershipPackages WHERE MembershipTier = ?`,
      [tier],
    );
    return rows[0] ? toPackageDto(rows[0]) : null;
  },

  /**
   * Một giao dịch AdminDB duy nhất: khóa dòng, kiểm tra Version (khóa lạc quan),
   * UPDATE (Version + 1) và INSERT AuditLogs (CONFIG_CHANGED). Lỗi một bước thì hủy cả hai.
   */
  updateWithAudit(
    tier: Tier,
    expectedVersion: number,
    fields: PackageUpdateFields,
    admin: { id: number; ip: string | null },
  ): Promise<UpdateResult> {
    return withTransaction(async (conn: PoolConnection) => {
      const [rows] = await conn.query<PackageRow[]>(
        `SELECT ${COLUMNS} FROM MembershipPackages WHERE MembershipTier = ? FOR UPDATE`,
        [tier],
      );
      const row = rows[0];
      if (!row) throw Errors.packageNotFound();
      const current = toPackageDto(row);

      if (current.version !== expectedVersion) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Cấu hình đã được người khác thay đổi, vui lòng tải lại', {
          data: current,
        });
      }

      const changes: PackageChange[] = [];
      for (const [key, newValue] of Object.entries(fields) as [EditableField, number | null][]) {
        const oldValue = current[key];
        if (oldValue !== newValue) changes.push({ field: key, oldValue, newValue });
      }
      if (changes.length === 0) return { version: current.version, changes: [] };

      const setClause = changes.map((c) => `${pascal(c.field)} = ?`).join(', ');
      const [res] = await conn.query(
        `UPDATE MembershipPackages
            SET ${setClause}, UpdatedAt = UTC_TIMESTAMP(6), UpdatedBy = ?, Version = Version + 1
          WHERE MembershipTier = ? AND Version = ?`,
        [...changes.map((c) => c.newValue), admin.id, tier, expectedVersion],
      );
      if ((res as { affectedRows: number }).affectedRows !== 1) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Cấu hình đã được người khác thay đổi, vui lòng tải lại');
      }

      const details = [`MembershipTier=${tier}`, ...changes.map((c) => `${pascal(c.field)}=${c.oldValue}->${c.newValue}`)].join('; ');
      await auditRepository.insert({ userId: admin.id, action: 'CONFIG_CHANGED', ipAddress: admin.ip, details }, conn);

      return { version: expectedVersion + 1, changes };
    });
  },
};
