import { describe, expect, it } from 'vitest';
import { CircuitBreaker, CircuitOpenError } from '../src/integrations/circuit-breaker';
import { fillBuckets, fillMonthly, lastMonthsVN, parseAnchorDate, resolveRange, resolveWindow } from '../src/modules/dashboard/period';
import { parseTier, validatePackageUpdate } from '../src/modules/packages/package.validation';
import { AppError } from '../src/common/errors';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as AppError).errorCode;
  }
  return undefined;
};

describe('resolveRange (giờ Việt Nam UTC+7)', () => {
  const now = new Date('2026-12-28T03:00:00Z'); // 10:00 thứ Hai 28/12/2026 giờ VN
  it('MONTH trùng ví dụ trong hồ sơ', () => {
    expect(resolveRange('MONTH', now).from.toISOString()).toBe('2026-11-30T17:00:00.000Z');
  });
  it('DAY bắt đầu 00:00 hôm nay', () => {
    expect(resolveRange('DAY', now).from.toISOString()).toBe('2026-12-27T17:00:00.000Z');
  });
  it('WEEK bắt đầu 00:00 thứ Hai: đúng thứ Hai, giữa tuần và Chủ nhật', () => {
    expect(resolveRange('WEEK', now).from.toISOString()).toBe('2026-12-27T17:00:00.000Z'); // thứ Hai 28/12
    const wed = new Date('2026-12-30T03:00:00Z');
    expect(resolveRange('WEEK', wed).from.toISOString()).toBe('2026-12-27T17:00:00.000Z');
    const sun = new Date('2027-01-03T10:00:00Z'); // Chủ nhật 3/1/2027 17:00 VN -> tuần bắt đầu thứ Hai 28/12
    expect(resolveRange('WEEK', sun).from.toISOString()).toBe('2026-12-27T17:00:00.000Z');
  });
  it('YEAR bắt đầu 1/1', () => {
    expect(resolveRange('YEAR', now).from.toISOString()).toBe('2025-12-31T17:00:00.000Z');
  });
  it('xử lý ranh giới ngày khi UTC còn hôm trước nhưng VN đã sang ngày mới', () => {
    const edge = new Date('2026-12-31T20:00:00Z'); // 03:00 ngày 1/1/2027 giờ VN
    expect(resolveRange('MONTH', edge).from.toISOString()).toBe('2026-12-31T17:00:00.000Z');
    expect(resolveRange('YEAR', edge).from.toISOString()).toBe('2026-12-31T17:00:00.000Z');
  });
});

describe('lastMonthsVN / fillMonthly', () => {
  it('trả về 12 tháng gần nhất tăng dần', () => {
    const m = lastMonthsVN(12, new Date('2026-12-01T00:00:00Z'));
    expect(m).toHaveLength(12);
    expect(m[0]).toBe('2026-01');
    expect(m[11]).toBe('2026-12');
  });
  it('điền 0 cho tháng thiếu và bỏ tháng ngoài cửa sổ', () => {
    const months = ['2026-11', '2026-12'];
    const out = fillMonthly(months, [{ month: '2026-12', count: 5 }, { month: '2020-01', count: 9 }], (month) => ({ month, count: 0 }));
    expect(out).toEqual([{ month: '2026-11', count: 0 }, { month: '2026-12', count: 5 }]);
  });
});

describe('validatePackageUpdate', () => {
  it('chấp nhận cập nhật hợp lệ gói VIP', () => {
    const r = validatePackageUpdate('VIP', { version: 1, price: 120000, maxBorrowDays: 45 });
    expect(r).toEqual({ version: 1, fields: { price: 120000, maxBorrowDays: 45 } });
  });
  it.each([
    ['VIP', { version: 1, maxBorrowBooks: -5 }, 'MAX_BOOKS_INVALID'],
    ['VIP', { version: 1, maxBorrowDays: 400 }, 'MAX_DAYS_INVALID'],
    ['VIP', { version: 1, price: -1 }, 'PRICE_INVALID'],
    ['VIP', { version: 1, price: 10_000_001 }, 'PRICE_INVALID'],
    ['VIP', { version: 1, price: 1.5 }, 'PRICE_INVALID'],
    ['VIP', { version: 1, durationDays: 0 }, 'DURATION_INVALID'],
    ['VIP', { version: 1, durationDays: null }, 'DURATION_INVALID'],
    ['VIP', { version: 1, depositDiscountPercent: 101 }, 'DISCOUNT_INVALID'],
    ['VIP', { version: 1, freeEbookPreviewPercent: -1 }, 'PREVIEW_INVALID'],
    ['VIP', { version: 1, overdueFinePerDay: 1_000_001 }, 'FINE_INVALID'],
    ['FREE', { version: 1, price: 5000 }, 'FREE_RULE_VIOLATION'],
    ['FREE', { version: 1, durationDays: 30 }, 'FREE_RULE_VIOLATION'],
    ['VIP', { price: 1000 }, 'VERSION_REQUIRED'],
    ['VIP', { version: 'x', price: 1000 }, 'VERSION_REQUIRED'],
    ['VIP', {}, 'BODY_INVALID'],
    ['VIP', { version: 1 }, 'BODY_INVALID'],
    ['VIP', { version: 1, packageName: 'Hack' }, 'BODY_INVALID'],
  ] as const)('%s %j -> %s', (tier, body, expected) => {
    expect(code(() => validatePackageUpdate(tier, body))).toBe(expected);
  });
  it('gói FREE cho phép price=0 và durationDays=null', () => {
    expect(validatePackageUpdate('FREE', { version: 2, price: 0, durationDays: null, maxBorrowBooks: 3 }).fields).toEqual({
      price: 0,
      durationDays: null,
      maxBorrowBooks: 3,
    });
  });
  it('parseTier: hạng không tồn tại -> PACKAGE_NOT_FOUND', () => {
    expect(parseTier('vip')).toBe('VIP');
    expect(code(() => parseTier('GOLD'))).toBe('PACKAGE_NOT_FOUND');
  });
});

describe('CircuitBreaker', () => {
  it('mở mạch sau N lỗi liên tiếp và từ chối ngay', async () => {
    const cb = new CircuitBreaker('t', { failureThreshold: 2, resetTimeoutMs: 50 });
    const boom = () => Promise.reject(new Error('x'));
    await expect(cb.exec(boom)).rejects.toThrow('x');
    await expect(cb.exec(boom)).rejects.toThrow('x');
    await expect(cb.exec(async () => 1)).rejects.toBeInstanceOf(CircuitOpenError);
    await new Promise((r) => setTimeout(r, 60));
    await expect(cb.exec(async () => 42)).resolves.toBe(42); // half-open -> closed
    expect(cb.currentState).toBe('CLOSED');
  });
  it('lỗi không tính là hỏng (4xx) không mở mạch', async () => {
    const cb = new CircuitBreaker('t', { failureThreshold: 1, isFailure: () => false });
    await expect(cb.exec(() => Promise.reject(new Error('4xx')))).rejects.toThrow();
    await expect(cb.exec(async () => 1)).resolves.toBe(1);
  });
});

describe('resolveWindow (kỳ có ngày chọn + cột biểu đồ)', () => {
  const now = new Date('2026-12-28T03:00:00Z'); // 10:00 thứ Hai 28/12/2026 giờ VN

  it('DAY: 24 giờ, cột sau thời điểm hiện tại là future', () => {
    const w = resolveWindow('DAY', undefined, now);
    expect(w.granularity).toBe('HOUR');
    expect(w.buckets).toHaveLength(24);
    expect(w.buckets[0]!.start.toISOString()).toBe('2026-12-27T17:00:00.000Z');
    expect(w.buckets.filter((b) => !b.future)).toHaveLength(11); // 00h..10h
    expect(w.isCurrent).toBe(true);
    expect(w.to).toEqual(now);
  });
  it('DAY của ngày đã qua: đủ 24 giờ, đến hết ngày, không future', () => {
    const w = resolveWindow('DAY', '2026-12-10', now);
    expect(w.isCurrent).toBe(false);
    expect(w.anchorDate).toBe('2026-12-10');
    expect(w.to.toISOString()).toBe('2026-12-10T16:59:59.999Z');
    expect(w.buckets.every((b) => !b.future)).toBe(true);
  });
  it('WEEK: 7 ngày Thứ Hai–Chủ Nhật chứa ngày chọn', () => {
    const w = resolveWindow('WEEK', '2026-12-16', now); // thứ Tư
    expect(w.granularity).toBe('DAY');
    expect(w.buckets).toHaveLength(7);
    expect(w.from.toISOString()).toBe('2026-12-13T17:00:00.000Z'); // thứ Hai 14/12
    expect(w.to.toISOString()).toBe('2026-12-20T16:59:59.999Z'); // hết Chủ Nhật 20/12
  });
  it('MONTH: các tuần cắt theo đầu/cuối tháng (12/2026 bắt đầu thứ Ba)', () => {
    const w = resolveWindow('MONTH', '2026-12-05', now);
    expect(w.granularity).toBe('WEEK');
    expect(w.upstreamGranularity).toBe('DAY');
    expect(w.buckets).toHaveLength(5); // 1–6, 7–13, 14–20, 21–27, 28–31
    expect(w.buckets[0]!.start.toISOString()).toBe('2026-11-30T17:00:00.000Z');
    expect(w.buckets[0]!.end.toISOString()).toBe('2026-12-06T17:00:00.000Z'); // 1–6/12 (thứ Ba–Chủ Nhật)
    expect(w.buckets[4]!.end.toISOString()).toBe('2026-12-31T17:00:00.000Z'); // 28–31/12
  });
  it('YEAR: 12 tháng, năm hiện tại có tháng future', () => {
    const w = resolveWindow('YEAR', undefined, now);
    expect(w.granularity).toBe('MONTH');
    expect(w.buckets).toHaveLength(12);
    expect(w.buckets[0]!.start.toISOString()).toBe('2025-12-31T17:00:00.000Z');
    expect(w.buckets.every((b) => !b.future)).toBe(true); // 28/12: tháng 12 là tháng cuối, đã bắt đầu
    const w2 = resolveWindow('YEAR', undefined, new Date('2026-03-15T00:00:00Z'));
    expect(w2.buckets.filter((b) => b.future)).toHaveLength(9);
  });
  it('các cột liền nhau, phủ kín kỳ', () => {
    for (const p of ['DAY', 'WEEK', 'MONTH', 'YEAR'] as const) {
      const w = resolveWindow(p, '2026-02-14', now);
      for (let i = 1; i < w.buckets.length; i++) expect(w.buckets[i]!.start).toEqual(w.buckets[i - 1]!.end);
      expect(w.buckets[0]!.start).toEqual(w.from);
    }
  });
  it('parseAnchorDate từ chối ngày không có thật', () => {
    expect(parseAnchorDate('2026-02-29')).toBeNull();
    expect(parseAnchorDate('2026-13-01')).toBeNull();
    expect(parseAnchorDate('28/12/2026')).toBeNull();
    expect(parseAnchorDate('2028-02-29')).not.toBeNull();
  });
  it('fillBuckets gom dòng theo cột (kể cả gom ngày thành tuần) và điền 0', () => {
    const w = resolveWindow('MONTH', '2026-12-05', now);
    const rows = [
      { start: '2026-11-30T17:00:00.000Z', count: 2 }, // 1/12
      { start: '2026-12-05T17:00:00.000Z', count: 3 }, // 6/12 -> vẫn tuần 1
      { start: '2026-12-13T17:00:00.000Z', count: 4 }, // 14/12 -> tuần 3
    ];
    const out = fillBuckets(w.buckets, rows, ['count']);
    expect(out.map((o) => o.count)).toEqual([5, 0, 4, 0, 0]);
  });
});
