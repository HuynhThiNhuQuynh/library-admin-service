export const TIERS = ['FREE', 'VIP'] as const;
export type Tier = (typeof TIERS)[number];

export interface PackageDto {
  id: number;
  membershipTier: Tier;
  packageName: string;
  price: number;
  durationDays: number | null;
  maxBorrowBooks: number;
  maxBorrowDays: number;
  depositDiscountPercent: number;
  freeEbookPreviewPercent: number;
  overdueFinePerDay: number;
  updatedAt: string; // ISO 8601 UTC
  updatedBy: number | null;
  version: number;
}

/** Các trường Admin được phép sửa (packageName và membershipTier chỉ đọc). */
export const EDITABLE_FIELDS = [
  'price',
  'durationDays',
  'maxBorrowBooks',
  'maxBorrowDays',
  'depositDiscountPercent',
  'freeEbookPreviewPercent',
  'overdueFinePerDay',
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

export type PackageUpdateFields = Partial<Record<EditableField, number | null>>;

export interface PackageChange {
  field: EditableField;
  oldValue: number | null;
  newValue: number | null;
}

export const FIELD_COLUMN: Record<EditableField, string> = {
  price: 'Price',
  durationDays: 'DurationDays',
  maxBorrowBooks: 'MaxBorrowBooks',
  maxBorrowDays: 'MaxBorrowDays',
  depositDiscountPercent: 'DepositDiscountPercent',
  freeEbookPreviewPercent: 'FreeEbookPreviewPercent',
  overdueFinePerDay: 'OverdueFinePerDay',
};
