import { AppError } from '../../common/errors';
import { logger } from '../../common/logger';
import { bookClient, borrowClient, userClient } from '../../integrations/clients';
import { fillBuckets, fillMonthly, lastMonthsVN, resolveWindow, type Period } from './period';

/** Thời gian chờ tối đa cho mỗi nhóm số liệu (kể cả retry): 3 giây. */
const GROUP_DEADLINE_MS = 3000;

export type SourceStatus = 'OK' | 'UNAVAILABLE';
export type Group = 'books' | 'users' | 'memberships' | 'revenue' | 'reads' | 'borrows';

const round1 = (n: number) => Math.round(n * 10) / 10;

function settle<T>(group: string, r: PromiseSettledResult<T>): T | null {
  if (r.status === 'fulfilled') return r.value;
  logger.warn({ err: r.reason, group }, 'Nhóm số liệu Dashboard không tải được');
  return null;
}

/**
 * Tổng hợp trực tiếp từ các service nguồn (không lưu snapshot trong AdminDB).
 * Nhóm lỗi = null + UNAVAILABLE, tuyệt đối không thay bằng 0. Tất cả lỗi -> 503.
 */
export async function buildDashboard(period: Period, now: Date = new Date(), anchorDate?: string) {
  const win = resolveWindow(period, anchorDate, now);
  const from = win.from.toISOString();
  const to = win.to.toISOString();
  const g = win.upstreamGranularity;
  const months = lastMonthsVN(12, now);
  const sum = (rows: Array<{ count: number }>) => rows.reduce((s, r) => s + r.count, 0);

  const [booksR, usersR, revenueR, readsR, borrowsR] = await Promise.allSettled([
    bookClient.statsBooks(GROUP_DEADLINE_MS),
    userClient.statsUsers(from, to, g, GROUP_DEADLINE_MS),
    userClient.statsMembershipRevenue(from, to, g, GROUP_DEADLINE_MS),
    bookClient.statsReads(from, to, g, GROUP_DEADLINE_MS),
    borrowClient.statsBorrows(from, to, g, GROUP_DEADLINE_MS),
  ]);

  const books = settle('books', booksR);
  const users = settle('users', usersR);
  const revenue = settle('revenue', revenueR);
  const reads = settle('reads', readsR);
  const borrows = settle('borrows', borrowsR);

  const status = (v: unknown): SourceStatus => (v === null ? 'UNAVAILABLE' : 'OK');
  const sourceStatus: Record<Group, SourceStatus> = {
    books: status(books),
    users: status(users),
    memberships: status(users), // users và memberships cùng lấy từ User Service
    revenue: status(revenue),
    reads: status(reads),
    borrows: status(borrows),
  };

  if (Object.values(sourceStatus).every((s) => s === 'UNAVAILABLE')) {
    throw new AppError(503, 'DASHBOARD_UNAVAILABLE', 'Không thể tải dữ liệu Dashboard, vui lòng thử lại sau');
  }

  const data = {
    books: books && {
      totalTitles: books.totalTitles,
      totalCopies: books.totalCopies,
      availableCopies: books.availableCopies,
      borrowedCopies: books.borrowedCopies,
      byCategory: books.byCategory,
    },
    users: users && {
      total: users.total,
      active: users.byStatus.ACTIVE,
      banned: users.byStatus.BANNED,
      byRole: users.byRole,
      newUsersByMonth: fillMonthly(months, users.newByMonth, (month) => ({ month, count: 0 })),
      newInPeriod: sum(users.newSeries),
      series: fillBuckets(win.buckets, users.newSeries, ['count']),
    },
    memberships: users && {
      free: users.free,
      vip: users.vip,
      vipActive: users.vipActive,
      vipExpired: users.vipExpired,
      vipRatioPercent: users.free + users.vip === 0 ? 0 : round1((users.vip / (users.free + users.vip)) * 100),
    },
    revenue: revenue && {
      currency: 'VND' as const,
      total: revenue.total,
      byTier: { FREE: 0, VIP: revenue.total },
      vipPurchases: revenue.purchases,
      revenueByMonth: fillMonthly(
        months,
        revenue.byMonth.map((r) => ({ month: r.month, free: 0, vip: r.vip, purchases: r.purchases })),
        (month) => ({ month, free: 0, vip: 0, purchases: 0 }),
      ),
      series: fillBuckets(win.buckets, revenue.series, ['vip', 'purchases']),
    },
    reads: reads && {
      total: reads.total,
      byMemberTier: reads.byMemberTier,
      readsByMonth: fillMonthly(months, reads.byMonth, (month) => ({ month, free: 0, vip: 0 })),
      series: fillBuckets(win.buckets, reads.series, ['free', 'vip']),
    },
    borrows: borrows && {
      totalTickets: borrows.totalTickets,
      unreturned: borrows.unreturned,
      overdue: borrows.overdue,
      unpaidFine: borrows.unpaidFine,
      borrowByMonth: fillMonthly(months, borrows.byMonth, (month) => ({ month, count: 0 })),
      newTicketsInPeriod: sum(borrows.series),
      series: fillBuckets(win.buckets, borrows.series, ['count']),
    },
  };

  return {
    success: true as const,
    partial: Object.values(sourceStatus).some((s) => s === 'UNAVAILABLE'),
    period,
    anchorDate: win.anchorDate,
    isCurrent: win.isCurrent,
    granularity: win.granularity,
    generatedAt: new Date().toISOString(),
    range: { from, to },
    sourceStatus,
    data,
  };
}
