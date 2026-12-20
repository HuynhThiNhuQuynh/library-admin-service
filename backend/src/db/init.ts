/**
 * Khởi tạo AdminDB: tạo CSDL + bảng + dữ liệu mặc định.
 *   npm run db:init              -> schema + seed gói FREE/VIP
 *   npm run db:init -- --sample  -> thêm nhật ký mẫu
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from '../config/env';

const dir = fileURLToPath(new URL('../../../database/', import.meta.url));
const files = ['01_schema.sql', '02_seed.sql', ...(process.argv.includes('--sample') ? ['03_sample_audit_logs.sql'] : [])];

const conn = await mysql.createConnection({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  multipleStatements: true,
  charset: 'utf8mb4',
  timezone: 'Z',
});

try {
  for (const file of files) {
    const sql = (await readFile(dir + file, 'utf8')).replaceAll('AdminDB', env.DB_NAME);
    await conn.query(sql);
    console.log(`✔ ${file}`);
  }
  console.log(`Hoàn tất: CSDL "${env.DB_NAME}" đã sẵn sàng.`);
} catch (err) {
  console.error('✖ Khởi tạo CSDL thất bại:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await conn.end();
}
