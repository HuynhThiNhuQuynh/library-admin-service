import { AppError, Errors } from '../../common/errors';
import { EDITABLE_FIELDS, type EditableField, type PackageUpdateFields, type Tier } from './package.types';

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

const bad = (code: string, message: string) => new AppError(400, code, message);

export interface ValidatedPackageUpdate {
  version: number;
  fields: PackageUpdateFields;
}

/**
 * Kiểm tra body PUT /packages/{tier} theo bảng quy tắc UC-15 và sheet Validation_Auth.
 * Thứ tự: body hợp lệ -> version -> từng trường.
 */
export function validatePackageUpdate(tier: Tier, body: unknown): ValidatedPackageUpdate {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw Errors.bodyInvalid();
  const input = body as Record<string, unknown>;
  const allowed = new Set<string>(['version', ...EDITABLE_FIELDS]);
  const keys = Object.keys(input);
  if (keys.length === 0 || keys.some((k) => !allowed.has(k))) throw Errors.bodyInvalid();

  if (!('version' in input) || !isInt(input.version, 1, 2_147_483_647)) {
    throw bad('VERSION_REQUIRED', 'Thiếu version của cấu hình');
  }
  const fieldKeys = keys.filter((k) => k !== 'version') as EditableField[];
  if (fieldKeys.length === 0) throw Errors.bodyInvalid();

  const fields: PackageUpdateFields = {};
  for (const key of fieldKeys) {
    const v = input[key];
    switch (key) {
      case 'price':
        if (tier === 'FREE') {
          if (v !== 0) throw bad('FREE_RULE_VIOLATION', 'Gói FREE luôn có Price = 0 và không có thời hạn');
        } else if (!isInt(v, 0, 10_000_000)) {
          throw bad('PRICE_INVALID', 'Price phải là số nguyên từ 0 đến 10.000.000');
        }
        fields.price = v as number;
        break;
      case 'durationDays':
        if (tier === 'FREE') {
          if (v !== null) throw bad('FREE_RULE_VIOLATION', 'Gói FREE luôn có Price = 0 và không có thời hạn');
          fields.durationDays = null;
        } else {
          if (!isInt(v, 1, 365)) throw bad('DURATION_INVALID', 'DurationDays phải là số nguyên từ 1 đến 365');
          fields.durationDays = v;
        }
        break;
      case 'maxBorrowBooks':
        if (!isInt(v, 1, 100)) throw bad('MAX_BOOKS_INVALID', 'MaxBorrowBooks phải là số nguyên từ 1 đến 100');
        fields.maxBorrowBooks = v;
        break;
      case 'maxBorrowDays':
        if (!isInt(v, 1, 365)) throw bad('MAX_DAYS_INVALID', 'MaxBorrowDays phải là số nguyên từ 1 đến 365');
        fields.maxBorrowDays = v;
        break;
      case 'depositDiscountPercent':
        if (!isInt(v, 0, 100)) throw bad('DISCOUNT_INVALID', 'DepositDiscountPercent phải là số nguyên từ 0 đến 100');
        fields.depositDiscountPercent = v;
        break;
      case 'freeEbookPreviewPercent':
        if (!isInt(v, 0, 100)) throw bad('PREVIEW_INVALID', 'FreeEbookPreviewPercent phải là số nguyên từ 0 đến 100');
        fields.freeEbookPreviewPercent = v;
        break;
      case 'overdueFinePerDay':
        if (!isInt(v, 0, 1_000_000)) throw bad('FINE_INVALID', 'OverdueFinePerDay phải là số nguyên từ 0 đến 1.000.000');
        fields.overdueFinePerDay = v;
        break;
    }
  }
  return { version: input.version as number, fields };
}

export function parseTier(raw: unknown): Tier {
  const t = typeof raw === 'string' ? raw.toUpperCase() : '';
  if (t === 'FREE' || t === 'VIP') return t;
  throw Errors.packageNotFound();
}
