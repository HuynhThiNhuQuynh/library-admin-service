import { env } from './config/env';
import { logger } from './common/logger';
import { closePool, pingDb } from './db/pool';
import { createApp } from './app';

const app = createApp();
const server = app.listen(env.PORT, async () => {
  logger.info(`Admin Service chạy tại http://localhost:${env.PORT}`);
  if (!(await pingDb())) {
    logger.warn(`Chưa kết nối được AdminDB (${env.DB_HOST}:${env.DB_PORT}/${env.DB_NAME}). Hãy chạy "npm run db:init" và kiểm tra .env`);
  }
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Nhận ${signal}, đang tắt dịch vụ...`);
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandledRejection'));
