import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false'])
  .default('true')
  .transform((v) => v === 'true');

/** Đọc nội dung PEM: ưu tiên biến trực tiếp (…_KEY), nếu không thì đọc theo đường dẫn (…_KEY_PATH). */
function readPem(inline: string | undefined, path: string | undefined, label: string): string {
  if (inline && inline.includes('BEGIN')) return inline.replace(/\\n/g, '\n');
  const p = path && path.trim() ? path.trim() : '';
  if (!p) throw new Error(`${label}: cần JWT_PUBLIC_KEY hoặc JWT_PUBLIC_KEY_PATH`);
  return readFileSync(isAbsolute(p) ? p : resolve(process.cwd(), p), 'utf8');
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().regex(/^[A-Za-z0-9_]+$/, 'DB_NAME chỉ gồm chữ, số, gạch dưới').default('AdminDB'),
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),

  // ---------- JWT người dùng: RS256 do User Service phát hành (hợp đồng co_che_xac_thuc) ----------
  // Verify bằng Public Key; role KHÔNG nằm trong JWT mà lấy từ introspection.
  JWT_PUBLIC_KEY: z.string().optional(),
  JWT_PUBLIC_KEY_PATH: z.string().default('src/config/user-access-public.pem'),
  JWT_ISSUER: z.string().default('urn:library:user-service'),
  JWT_AUDIENCE: z.string().default('library-api'),
  JWT_KID: z.string().default('user-access-v1'),
  JWT_TYP: z.string().default('at+jwt'),
  JWT_CLOCK_TOLERANCE_SEC: z.coerce.number().int().min(0).max(300).default(30),

  // ---------- Khóa liên dịch vụ: MỖI CHIỀU GỌI MỘT KHÓA RIÊNG (X-Internal-Api-Key) ----------
  // Admin là bên GỌI (đính kèm khi gọi service khác):
  ADMIN_TO_USER_KEY: z.string().min(8, 'ADMIN_TO_USER_KEY cần tối thiểu 8 ký tự'),
  ADMIN_TO_BOOK_KEY: z.string().min(8, 'ADMIN_TO_BOOK_KEY cần tối thiểu 8 ký tự'),
  ADMIN_TO_BORROW_KEY: z.string().min(8, 'ADMIN_TO_BORROW_KEY cần tối thiểu 8 ký tự'),
  // Admin là bên NHẬN cho GET /admin/packages/{tier} (Admin cấp khóa cho từng bên gọi):
  BORROW_TO_ADMIN_KEY: z.string().optional(),
  USER_TO_ADMIN_KEY: z.string().optional(),
  BOOK_TO_ADMIN_KEY: z.string().optional(),

  USER_SERVICE_URL: z.url().default('http://localhost:4100'),
  BOOK_SERVICE_URL: z.url().default('http://localhost:4100'),
  BORROW_SERVICE_URL: z.url().default('http://localhost:4100'),
  UPSTREAM_TIMEOUT_MS: z.coerce.number().int().min(100).default(3000),
  UPSTREAM_RETRIES: z.coerce.number().int().min(0).max(5).default(2),

  // Introspection bắt buộc để lấy roles và kiểm tra phiên bị thu hồi; không cache (theo hợp đồng).
  INTROSPECT_ENABLED: bool,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Cấu hình môi trường không hợp lệ:');
  for (const issue of parsed.error.issues) {
    console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';

/** Public Key RS256 (PEM) dùng verify JWT người dùng; nạp một lần khi khởi động. */
let jwtPublicKey: string;
try {
  jwtPublicKey = readPem(env.JWT_PUBLIC_KEY, env.JWT_PUBLIC_KEY_PATH, 'JWT Public Key');
} catch (err) {
  console.error('❌ Không nạp được JWT Public Key:', (err as Error).message);
  process.exit(1);
}
export const JWT_PUBLIC_KEY = jwtPublicKey;

/** Các khóa nội bộ mà Admin CHẤP NHẬN cho GET /admin/packages/{tier} (ánh xạ khóa -> tên bên gọi). */
export const INBOUND_INTERNAL_KEYS: Array<{ key: string; caller: string }> = [
  { key: env.BORROW_TO_ADMIN_KEY ?? '', caller: 'borrow-service' },
  { key: env.USER_TO_ADMIN_KEY ?? '', caller: 'user-service' },
  { key: env.BOOK_TO_ADMIN_KEY ?? '', caller: 'book-service' },
].filter((k) => k.key.length >= 8);
