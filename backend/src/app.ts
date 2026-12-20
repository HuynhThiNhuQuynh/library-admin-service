import { randomUUID } from 'node:crypto';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { logger } from './common/logger';
import { pingDb } from './db/pool';
import { errorHandler, notFoundHandler } from './middlewares/error-handler';
import { adminRouter } from './routes';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // phía sau Gateway/Nginx: lấy IP thật của Admin để ghi AuditLogs

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = (req.headers['x-request-id'] as string | undefined) ?? randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      autoLogging: { ignore: (req) => req.url === '/health' },
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGINS.split(',').map((s) => s.trim()),
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id', 'X-Internal-Api-Key'],
      maxAge: 600,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'admin-service', time: new Date().toISOString() });
  });
  app.get('/health/ready', async (_req, res) => {
    const db = await pingDb();
    res.status(db ? 200 : 503).json({ status: db ? 'ready' : 'degraded', checks: { adminDb: db ? 'up' : 'down' } });
  });

  app.use(
    '/api/',
    rateLimit({
      windowMs: 60_000,
      limit: env.NODE_ENV === 'test' ? 10_000 : 600,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { success: false, errorCode: 'RATE_LIMITED', message: 'Bạn thao tác quá nhanh, vui lòng thử lại sau' },
    }),
  );
  app.use('/api/v1/admin', adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
