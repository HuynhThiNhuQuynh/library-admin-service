import { AppError, Errors } from '../../src/common/errors';
import type { PackageChange, PackageDto, PackageUpdateFields, Tier, EditableField } from '../../src/modules/packages/package.types';
import { auditRepository } from './audit.repository.fake';

const now = () => new Date().toISOString();
const pkgs: PackageDto[] = [
  { id: 1, membershipTier: 'FREE', packageName: 'Gói miễn phí', price: 0, durationDays: null, maxBorrowBooks: 2, maxBorrowDays: 14, depositDiscountPercent: 0, freeEbookPreviewPercent: 10, overdueFinePerDay: 5000, updatedAt: now(), updatedBy: null, version: 1 },
  { id: 2, membershipTier: 'VIP', packageName: 'Gói VIP', price: 99000, durationDays: 30, maxBorrowBooks: 5, maxBorrowDays: 30, depositDiscountPercent: 50, freeEbookPreviewPercent: 100, overdueFinePerDay: 5000, updatedAt: now(), updatedBy: null, version: 1 },
];

export const packageRepository = {
  async findAll() {
    return pkgs.map((p) => ({ ...p }));
  },
  async findByTier(tier: Tier) {
    const p = pkgs.find((x) => x.membershipTier === tier);
    return p ? { ...p } : null;
  },
  async updateWithAudit(tier: Tier, version: number, fields: PackageUpdateFields, admin: { id: number; ip: string | null }) {
    const cur = pkgs.find((p) => p.membershipTier === tier);
    if (!cur) throw Errors.packageNotFound();
    if (cur.version !== version) throw new AppError(409, 'VERSION_CONFLICT', 'Cấu hình đã được người khác thay đổi, vui lòng tải lại', { data: { ...cur } });
    const changes: PackageChange[] = [];
    for (const [k, v] of Object.entries(fields) as [EditableField, number | null][]) if (cur[k] !== v) changes.push({ field: k, oldValue: cur[k], newValue: v });
    if (!changes.length) return { version: cur.version, changes: [] };
    for (const c of changes) (cur as unknown as Record<string, unknown>)[c.field] = c.newValue;
    cur.version += 1;
    cur.updatedAt = now();
    cur.updatedBy = admin.id;
    const cols: Record<string, string> = { price: 'Price', durationDays: 'DurationDays', maxBorrowBooks: 'MaxBorrowBooks', maxBorrowDays: 'MaxBorrowDays', depositDiscountPercent: 'DepositDiscountPercent', freeEbookPreviewPercent: 'FreeEbookPreviewPercent', overdueFinePerDay: 'OverdueFinePerDay' };
    await auditRepository.insert({ userId: admin.id, action: 'CONFIG_CHANGED', ipAddress: admin.ip, details: [`MembershipTier=${tier}`, ...changes.map((c) => `${cols[c.field]}=${c.oldValue}->${c.newValue}`)].join('; ') });
    return { version: cur.version, changes };
  },
};
