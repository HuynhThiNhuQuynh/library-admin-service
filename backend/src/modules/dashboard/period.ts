export const PERIODS = ['DAY', 'WEEK', 'MONTH', 'YEAR'] as const;
export type Period = (typeof PERIODS)[number];

/** Việt Nam là UTC+7 quanh năm (không có giờ mùa hè). */
const VN_OFFSET_MS = 7 * 3_600_000;

export interface DateRange {
  from: Date; // UTC
  to: Date; // UTC
}

/** Đơn vị của từng cột trên biểu đồ: DAY -> giờ, WEEK -> ngày, MONTH -> tuần, YEAR -> tháng. */
export type Granularity = 'HOUR' | 'DAY' | 'WEEK' | 'MONTH';
/** Đơn vị mà service nguồn hỗ trợ (tuần được Admin Service gom từ ngày). */
export type UpstreamGranularity = 'HOUR' | 'DAY' | 'MONTH';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Một cột của biểu đồ: [start, end) tính bằng UTC, ranh giới theo giờ VN. */
export interface Bucket {
  start: Date;
  end: Date;
  future: boolean; // chưa tới thời điểm hiện tại, chưa có dữ liệu
}

export interface PeriodWindow {
  period: Period;
  anchorDate: string; // YYYY-MM-DD (giờ VN) thuộc kỳ được xem
  isCurrent: boolean;
  from: Date;
  to: Date; // kỳ hiện tại: đến bây giờ; kỳ đã qua: đến hết kỳ
  granularity: Granularity;
  upstreamGranularity: UpstreamGranularity;
  buckets: Bucket[];
}

const MIN_ANCHOR = '2000-01-01';

/** Đọc "YYYY-MM-DD" thành mili giây UTC của 00:00 ngày đó (dùng như giờ VN). Sai ngày thực -> null. */
export function parseAnchorDate(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return ms;
}

export const toDateText = (vnMs: number) => new Date(vnMs).toISOString().slice(0, 10);

/** Ngày hôm nay theo giờ VN dạng "YYYY-MM-DD". */
export const todayVN = (now: Date = new Date()) => toDateText(Math.floor((now.getTime() + VN_OFFSET_MS) / DAY_MS) * DAY_MS);

export { MIN_ANCHOR };

/**
 * Ranh giới kỳ tính theo giờ Việt Nam, trả về UTC, đến thời điểm hiện tại:
 * DAY từ 00:00 hôm nay; WEEK từ 00:00 thứ Hai; MONTH từ ngày 1; YEAR từ 1/1.
 */
export function resolveRange(period: Period, now: Date = new Date()): DateRange {
  const vn = new Date(now.getTime() + VN_OFFSET_MS); // đọc bằng getUTC* = đọc giờ VN
  const y = vn.getUTCFullYear();
  const m = vn.getUTCMonth();
  const d = vn.getUTCDate();

  let startVn: number;
  switch (period) {
    case 'DAY':
      startVn = Date.UTC(y, m, d);
      break;
    case 'WEEK':
      startVn = Date.UTC(y, m, d - ((vn.getUTCDay() + 6) % 7)); // thứ Hai = 0
      break;
    case 'MONTH':
      startVn = Date.UTC(y, m, 1);
      break;
    case 'YEAR':
      startVn = Date.UTC(y, 0, 1);
      break;
  }
  return { from: new Date(startVn - VN_OFFSET_MS), to: now };
}

/**
 * Kỳ được xem: anchorDate là một ngày bất kỳ nằm trong kỳ (mặc định hôm nay).
 * DAY = ngày đó; WEEK = tuần Thứ Hai–Chủ Nhật chứa ngày đó; MONTH = tháng chứa ngày đó; YEAR = năm chứa ngày đó.
 * Kỳ hiện tại tính đến bây giờ, kỳ đã qua tính đến hết kỳ.
 * Cột biểu đồ: DAY -> 24 giờ; WEEK -> 7 ngày; MONTH -> các tuần (Thứ Hai–Chủ Nhật, cắt theo đầu/cuối tháng); YEAR -> 12 tháng.
 */
export function resolveWindow(period: Period, anchor: string | undefined, now: Date = new Date()): PeriodWindow {
  const todayMs = parseAnchorDate(todayVN(now))!;
  const anchorMs = anchor ? (parseAnchorDate(anchor) ?? todayMs) : todayMs;
  const a = new Date(anchorMs);
  const y = a.getUTCFullYear();
  const m = a.getUTCMonth();
  const d = a.getUTCDate();

  let startVn: number;
  let endVn: number; // không bao gồm
  let granularity: Granularity;
  let upstreamGranularity: UpstreamGranularity;
  switch (period) {
    case 'DAY':
      startVn = Date.UTC(y, m, d);
      endVn = startVn + DAY_MS;
      granularity = 'HOUR';
      upstreamGranularity = 'HOUR';
      break;
    case 'WEEK':
      startVn = Date.UTC(y, m, d - ((a.getUTCDay() + 6) % 7));
      endVn = startVn + 7 * DAY_MS;
      granularity = 'DAY';
      upstreamGranularity = 'DAY';
      break;
    case 'MONTH':
      startVn = Date.UTC(y, m, 1);
      endVn = Date.UTC(y, m + 1, 1);
      granularity = 'WEEK';
      upstreamGranularity = 'DAY';
      break;
    case 'YEAR':
      startVn = Date.UTC(y, 0, 1);
      endVn = Date.UTC(y + 1, 0, 1);
      granularity = 'MONTH';
      upstreamGranularity = 'MONTH';
      break;
  }

  const nowMs = now.getTime();
  const cut: number[] = [startVn];
  if (granularity === 'HOUR') for (let t = startVn + HOUR_MS; t < endVn; t += HOUR_MS) cut.push(t);
  else if (granularity === 'DAY') for (let t = startVn + DAY_MS; t < endVn; t += DAY_MS) cut.push(t);
  else if (granularity === 'WEEK') {
    for (let t = startVn + DAY_MS; t < endVn; t += DAY_MS) if (new Date(t).getUTCDay() === 1) cut.push(t); // mỗi Thứ Hai
  } else for (let mo = 1; mo < 12; mo++) cut.push(Date.UTC(y, mo, 1));

  const buckets: Bucket[] = cut.map((c, i) => {
    const start = new Date(c - VN_OFFSET_MS);
    const end = new Date((cut[i + 1] ?? endVn) - VN_OFFSET_MS);
    return { start, end, future: start.getTime() > nowMs };
  });

  const periodStart = new Date(startVn - VN_OFFSET_MS);
  const periodEnd = new Date(endVn - VN_OFFSET_MS);
  const isCurrent = nowMs < periodEnd.getTime();
  return {
    period,
    anchorDate: toDateText(anchorMs),
    isCurrent,
    from: periodStart,
    to: isCurrent ? now : new Date(periodEnd.getTime() - 1),
    granularity,
    upstreamGranularity,
    buckets,
  };
}

/** Gom các dòng của service nguồn (có `start` UTC) vào từng cột; cột không có dữ liệu = 0. */
export function fillBuckets<K extends string>(
  buckets: Bucket[],
  rows: Array<{ start: string } & Record<K, number>>,
  keys: readonly K[],
): Array<{ start: string; end: string; future: boolean } & Record<K, number>> {
  const parsed = rows.map((r) => ({ t: new Date(r.start).getTime(), r }));
  return buckets.map((b) => {
    const out: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
    for (const { t, r } of parsed) {
      if (t >= b.start.getTime() && t < b.end.getTime()) for (const k of keys) out[k]! += r[k];
    }
    return { start: b.start.toISOString(), end: b.end.toISOString(), future: b.future, ...out } as any;
  });
}

/** 12 tháng gần nhất theo giờ VN, tăng dần, dạng "YYYY-MM". */
export function lastMonthsVN(count = 12, now: Date = new Date()): string[] {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = vn.getUTCMonth();
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - i, 1));
    out.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/** Điền 0 cho tháng không có dữ liệu và loại tháng nằm ngoài cửa sổ 12 tháng. */
export function fillMonthly<T extends { month: string }>(months: string[], rows: T[], empty: (month: string) => T): T[] {
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  return months.map((month) => byMonth.get(month) ?? empty(month));
}
