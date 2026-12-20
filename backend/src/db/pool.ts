import mysql, { type Pool, type PoolConnection } from 'mysql2/promise';
import { env } from '../config/env';
import { logger } from '../common/logger';

let pool: Pool | undefined;

/** Pool dùng chung. Mọi kết nối đều đặt múi giờ UTC để DATETIME lưu/đọc nhất quán. */
export function getPool(): Pool {
  if (!pool) {
    pool = mysql.createPool({
      host: env.DB_HOST,
      port: env.DB_PORT,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME,
      connectionLimit: env.DB_POOL_SIZE,
      waitForConnections: true,
      queueLimit: 0,
      charset: 'utf8mb4',
      timezone: 'Z',
      decimalNumbers: true, // DECIMAL -> number thay vì chuỗi
      connectTimeout: 5000,
      enableKeepAlive: true,
    });
    pool.pool.on('connection', (conn) => {
      conn.query("SET time_zone = '+00:00'", (err) => {
        if (err) logger.error({ err }, 'Không đặt được time_zone UTC cho kết nối MySQL');
      });
    });
  }
  return pool;
}

export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch (rollbackErr) {
      logger.error({ err: rollbackErr }, 'Rollback giao dịch thất bại');
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function pingDb(): Promise<boolean> {
  try {
    await getPool().query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}
