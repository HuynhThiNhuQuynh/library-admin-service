/**
 * Dữ liệu giả lập (trong bộ nhớ) cho User / Book / Borrow Service.
 * Chỉ phục vụ chạy thử Admin Service. Dữ liệu được sinh ngẫu nhiên có hạt giống cố định.
 */
export type Role = 'READER' | 'LIBRARIAN' | 'ADMIN';
export type Status = 'ACTIVE' | 'BANNED' | 'DELETED';
export type Tier = 'FREE' | 'VIP';

export interface MockUser {
  id: number;
  username: string;
  email: string;
  fullName: string;
  role: Role;
  status: Status;
  membershipTier: Tier;
  vipExpiredAt: string | null;
  createdAt: string;
  password: string;
}

const DAY = 86_400_000;
const VN = 7 * 3_600_000;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261201);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));

export const monthKeyVN = (d: Date | string | number) => {
  const vn = new Date(new Date(d).getTime() + VN);
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}`;
};

export function last12Months(now = new Date()): string[] {
  const vn = new Date(now.getTime() + VN);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() - (11 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, '.');

const HO = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Phan', 'Vũ', 'Võ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương', 'Lý'];
const DEM = ['Văn', 'Thị', 'Minh', 'Quốc', 'Hoài', 'Ngọc', 'Thanh', 'Gia', 'Anh', 'Đức', 'Khánh', 'Thu'];
const TEN = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Hải', 'Hiếu', 'Huy', 'Khoa', 'Lan', 'Linh', 'Long', 'Mai', 'Nam', 'Nhi', 'Phong', 'Quân', 'Sơn', 'Thảo', 'Trang', 'Tú', 'Uyên', 'Vy', 'Yến'];

const now = new Date();
export const users: MockUser[] = [];
let nextId = 1;

function addUser(fullName: string, role: Role, usernameOverride?: string): MockUser {
  const id = nextId++;
  const username = usernameOverride ?? `${slug(fullName)}${id}`;
  const u: MockUser = {
    id,
    username,
    email: `${username}@thuvien.vn`,
    fullName,
    role,
    status: 'ACTIVE',
    membershipTier: 'FREE',
    vipExpiredAt: null,
    createdAt: new Date(now.getTime() - between(1, 360) * DAY).toISOString(),
    password: role === 'ADMIN' ? 'Admin@123' : 'User@123',
  };
  users.push(u);
  return u;
}

addUser('Nguyễn Quản Trị', 'ADMIN', 'admin');
addUser('Trần Minh Khoa', 'ADMIN', 'khoa.tran');
addUser('Lê Thu Hà', 'LIBRARIAN');
addUser('Phạm Quốc Bảo', 'LIBRARIAN');
addUser('Hoàng Ngọc Lan', 'LIBRARIAN');
for (let i = 0; i < 52; i++) {
  addUser(`${pick(HO)} ${pick(DEM)} ${pick(TEN)}`, 'READER');
}

// Hạng thành viên, trạng thái
const readers = users.filter((u) => u.role === 'READER');
readers.forEach((u, i) => {
  if (i % 4 === 0) {
    u.membershipTier = 'VIP';
    const expired = i % 12 === 0;
    u.vipExpiredAt = new Date(now.getTime() + (expired ? -between(2, 40) : between(3, 60)) * DAY).toISOString();
  }
});
readers[3]!.status = 'BANNED';
readers[9]!.status = 'BANNED';
readers[17]!.status = 'BANNED';
readers[30]!.status = 'DELETED';

// Đơn mua/gia hạn VIP đã thanh toán (số tiền lưu lúc tạo đơn)
export interface VipOrder {
  userId: number;
  amount: number;
  paidAt: string;
}
export const vipOrders: VipOrder[] = [];
for (const u of readers.filter((r) => r.membershipTier === 'VIP')) {
  const n = between(1, 4);
  for (let k = 0; k < n; k++) {
    const daysAgo = between(1, 350);
    vipOrders.push({ userId: u.id, amount: daysAgo > 200 ? 79000 : 99000, paidAt: new Date(now.getTime() - daysAgo * DAY).toISOString() });
  }
}

// Vài đơn mới trong 36 giờ gần nhất để kỳ Ngày/Tuần/Tháng đều có số liệu
for (const [i, u] of readers.filter((r) => r.membershipTier === 'VIP').slice(0, 4).entries()) {
  vipOrders.push({ userId: u.id, amount: 99000, paidAt: new Date(now.getTime() - (i * 7 + 1) * 3_600_000).toISOString() });
}

// Đơn của 1-2 ngày trước (nằm trong tuần hiện tại tùy thứ trong tuần)
for (const [i, u] of readers.filter((r) => r.membershipTier === 'VIP').slice(12, 14).entries()) {
  vipOrders.push({ userId: u.id, amount: 99000, paidAt: new Date(now.getTime() - (1.1 + i * 0.4) * DAY).toISOString() });
}

// Vài đơn rải trong 2-20 ngày gần nhất để kỳ Tuần và Tháng khác kỳ Ngày
for (const [i, u] of readers.filter((r) => r.membershipTier === 'VIP').slice(4, 12).entries()) {
  vipOrders.push({ userId: u.id, amount: 99000, paidAt: new Date(now.getTime() - (2 + i * 2.4) * DAY).toISOString() });
}

// Lượt đọc Ebook theo ngày (365 ngày gần nhất)
export const dailyReads: { date: string; free: number; vip: number }[] = Array.from({ length: 365 }, (_, i) => ({
  date: new Date(now.getTime() - i * DAY).toISOString(),
  free: between(6, 28) + Math.floor((365 - i) / 40),
  vip: between(2, 14) + Math.floor((365 - i) / 60),
}));

// Phiếu mượn
export type BorrowStatus = 'PENDING' | 'APPROVED' | 'OVERDUE' | 'RETURNED';
export interface Borrow {
  id: number;
  userId: number;
  status: BorrowStatus;
  createdAt: string;
  fine: number;
}
export const borrows: Borrow[] = [];
for (let i = 1; i <= 260; i++) {
  const u = pick(readers);
  const daysAgo = Math.floor(Math.pow(rand(), 1.4) * 360);
  let status: BorrowStatus = 'RETURNED';
  if (daysAgo < 5) status = pick(['PENDING', 'APPROVED'] as const);
  else if (daysAgo < 25 && rand() < 0.35) status = 'APPROVED';
  else if (daysAgo < 60 && rand() < 0.12) status = 'OVERDUE';
  borrows.push({
    id: i,
    userId: u.id,
    status,
    createdAt: new Date(now.getTime() - daysAgo * DAY).toISOString(),
    fine: status === 'OVERDUE' ? between(1, 12) * 5000 : 0,
  });
}
// Bảo đảm có ít nhất một độc giả không thể xóa (còn phiếu chưa trả) để thử E3
borrows.push({ id: 999, userId: readers[1]!.id, status: 'OVERDUE', createdAt: new Date(now.getTime() - 40 * DAY).toISOString(), fine: 35000 });

// ---- Làm cho dữ liệu có giờ giấc tự nhiên và có dữ liệu trong ngày hôm nay ----
const jitter = (i: number) => (i * 2654435761) % DAY;
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
users.forEach((u, i) => {
  if (Date.now() - Date.parse(u.createdAt) > 1.5 * DAY) u.createdAt = new Date(Date.parse(u.createdAt) - jitter(i + 1)).toISOString();
});
borrows.forEach((b, i) => {
  if (b.id !== 999 && Date.now() - Date.parse(b.createdAt) > 1.5 * DAY) b.createdAt = new Date(Date.parse(b.createdAt) - jitter(i + 7)).toISOString();
});
vipOrders.forEach((o, i) => {
  if (Date.now() - Date.parse(o.paidAt) > 1.5 * DAY) o.paidAt = new Date(Date.parse(o.paidAt) - jitter(i + 13)).toISOString();
});
// Vài tài khoản và phiếu mượn phát sinh trong ngày
[2.5, 8.5].forEach((h, i) => { readers[10 + i]!.createdAt = hoursAgo(h); });
[0.7, 1.9, 3.4, 5.2, 8.1, 11.6].forEach((h, i) => { borrows[i]!.createdAt = hoursAgo(h); });
// Vài đơn VIP cách nhau vài giờ trong ngày
[1.2, 4.7, 9.3].forEach((h, i) => { vipOrders.push({ userId: readers[20 + i]!.id, amount: 99000, paidAt: hoursAgo(h) }); });

// ---- Lượt đọc theo giờ (suy ra từ số liệu theo ngày, giờ cao điểm buổi tối) ----
const HOUR_W = [1, 1, 1, 1, 1, 2, 3, 4, 5, 5, 5, 6, 6, 5, 5, 5, 6, 7, 8, 9, 9, 8, 5, 3];
export const hourlyReads: { at: number; free: number; vip: number }[] = [];
for (const d of dailyReads) {
  const dayStart = Math.floor((Date.parse(d.date) + VN) / DAY) * DAY - VN;
  const hours = Array.from({ length: 24 }, (_, h) => h).filter((h) => dayStart + h * 3_600_000 <= now.getTime());
  const totalW = hours.reduce((s, h) => s + HOUR_W[h]!, 0);
  // Chia theo trọng số, phần dư phân cho các giờ có phần thập phân lớn nhất (phân bố mượt, tổng không đổi)
  const part = (n: number) => {
    const exact = hours.map((h) => ({ h, v: (n * HOUR_W[h]!) / totalW }));
    const out = new Map(exact.map((e) => [e.h, Math.floor(e.v)]));
    let rest = n - [...out.values()].reduce((s, v) => s + v, 0);
    for (const e of [...exact].sort((x, y) => y.v - Math.floor(y.v) - (x.v - Math.floor(x.v)))) {
      if (rest-- <= 0) break;
      out.set(e.h, out.get(e.h)! + 1);
    }
    return out;
  };
  const f = part(d.free);
  const v = part(d.vip);
  for (const h of hours) hourlyReads.push({ at: dayStart + h * 3_600_000, free: f.get(h)!, vip: v.get(h)! });
}

export type Granularity = 'HOUR' | 'DAY' | 'MONTH';
/** Đầu cột (UTC) chứa mốc thời gian, ranh giới theo giờ VN. */
export function bucketStartVN(ms: number, g: Granularity): number {
  const vn = ms + VN;
  if (g === 'HOUR') return Math.floor(vn / 3_600_000) * 3_600_000 - VN;
  if (g === 'DAY') return Math.floor(vn / DAY) * DAY - VN;
  const d = new Date(vn);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - VN;
}
export const parseGranularity = (v: unknown): Granularity => (v === 'HOUR' || v === 'MONTH' ? v : 'DAY');

/** Cộng dồn các mục trong [from, to] vào cột; chỉ trả cột có dữ liệu (Admin Service sẽ điền 0 cho cột trống). */
export function seriesOf<T, K extends string>(
  items: T[],
  at: (t: T) => number,
  from: Date,
  to: Date,
  g: Granularity,
  values: (t: T) => Record<K, number>,
  zero: Record<K, number>,
): Array<{ start: string } & Record<K, number>> {
  const map = new Map<number, Record<K, number>>();
  for (const it of items) {
    const t = at(it);
    if (t < from.getTime() || t > to.getTime()) continue;
    const k = bucketStartVN(t, g);
    const cur = map.get(k) ?? { ...zero };
    const v = values(it);
    for (const key of Object.keys(zero) as K[]) cur[key] += v[key];
    map.set(k, cur);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => ({ start: new Date(k).toISOString(), ...v }));
}

export const CATEGORIES: [string, number][] = [
  ['Lập trình', 38],
  ['Kinh tế', 31],
  ['Văn học', 44],
  ['Khoa học', 27],
  ['Lịch sử', 22],
  ['Kỹ năng sống', 29],
  ['Thiếu nhi', 25],
  ['Ngoại ngữ', 18],
];
