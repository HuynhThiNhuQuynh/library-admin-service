import { z } from 'zod';

/**
 * Hợp đồng dữ liệu với User / Book / Borrow Service (xem sheet Upstream_Needs).
 * Dữ liệu sai định dạng bị coi là service không khả dụng (không bao giờ thay bằng 0).
 */
export const roleEnum = z.enum(['READER', 'LIBRARIAN', 'ADMIN']);
export const statusEnum = z.enum(['ACTIVE', 'BANNED', 'DELETED']);
export const tierEnum = z.enum(['FREE', 'VIP']);

export type Role = z.infer<typeof roleEnum>;
export type UserStatus = z.infer<typeof statusEnum>;
export type Tier = z.infer<typeof tierEnum>;

export const upstreamUserSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  email: z.string(),
  fullName: z.string(),
  role: roleEnum,
  status: statusEnum,
  membershipTier: tierEnum,
  vipExpiredAt: z.string().nullable().optional().transform((v) => v ?? null),
});
export type UpstreamUser = z.infer<typeof upstreamUserSchema>;

export const userListSchema = z.object({
  data: z.array(upstreamUserSchema),
  pagination: z.object({ total: z.number().int() }).passthrough(),
});

export const roleChangeSchema = z.object({
  oldRole: roleEnum,
  newRole: roleEnum,
  revokedSessions: z.number().int().default(0),
});

export const statusChangeSchema = z.object({
  oldStatus: statusEnum,
  newStatus: statusEnum,
  revokedSessions: z.number().int().default(0),
});

export const membershipChangeSchema = z.object({
  oldTier: tierEnum,
  newTier: tierEnum,
  vipExpiredAt: z.string().nullable().optional().transform((v) => v ?? null),
});

const month = z.string().regex(/^\d{4}-\d{2}$/);
const start = z.string().datetime({ offset: true }); // đầu cột, UTC, ranh giới theo giờ VN

export const userStatsSchema = z.object({
  total: z.number(),
  byStatus: z.object({ ACTIVE: z.number(), BANNED: z.number() }).passthrough(),
  byRole: z.object({ READER: z.number(), LIBRARIAN: z.number(), ADMIN: z.number() }),
  newByMonth: z.array(z.object({ month, count: z.number() })),
  /** Người dùng mới theo granularity trong [from, to]; chỉ cần trả cột có dữ liệu. */
  newSeries: z.array(z.object({ start, count: z.number() })),
  free: z.number(),
  vip: z.number(),
  vipActive: z.number(),
  vipExpired: z.number(),
});

export const revenueStatsSchema = z.object({
  total: z.number(),
  purchases: z.number(),
  byMonth: z.array(z.object({ month, vip: z.number(), purchases: z.number() })),
  series: z.array(z.object({ start, vip: z.number(), purchases: z.number() })),
});

export const bookStatsSchema = z.object({
  totalTitles: z.number(),
  totalCopies: z.number(),
  availableCopies: z.number(),
  borrowedCopies: z.number(),
  byCategory: z.array(z.object({ category: z.string(), count: z.number() })),
});

export const readStatsSchema = z.object({
  total: z.number(),
  byMemberTier: z.object({ FREE: z.number(), VIP: z.number() }),
  byMonth: z.array(z.object({ month, free: z.number(), vip: z.number() })),
  series: z.array(z.object({ start, free: z.number(), vip: z.number() })),
});

export const borrowStatsSchema = z.object({
  totalTickets: z.number(),
  unreturned: z.number(),
  overdue: z.number(),
  unpaidFine: z.number(),
  byMonth: z.array(z.object({ month, count: z.number() })),
  /** Phiếu mượn tạo mới theo granularity trong [from, to]. */
  series: z.array(z.object({ start, count: z.number() })),
});

export type UserStats = z.infer<typeof userStatsSchema>;
export type RevenueStats = z.infer<typeof revenueStatsSchema>;
export type BookStats = z.infer<typeof bookStatsSchema>;
export type ReadStats = z.infer<typeof readStatsSchema>;
export type BorrowStats = z.infer<typeof borrowStatsSchema>;
