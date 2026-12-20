import { logger } from '../../common/logger';
import { auditRepository } from './audit.repository';
import type { AuditEntry, AuditListQuery } from './audit.types';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const auditService = {
  /** Ghi nhật ký, thử tối đa 3 lần (theo mục "Quy tắc nhất quán khi ghi AuditLogs"). */
  async writeWithRetry(entry: AuditEntry, attempts = 3, delayMs = 120): Promise<void> {
    let lastErr: unknown;
    for (let i = 1; i <= attempts; i++) {
      try {
        await auditRepository.insert(entry);
        return;
      } catch (err) {
        lastErr = err;
        logger.warn({ err, attempt: i, action: entry.action }, 'Ghi AuditLogs thất bại');
        if (i < attempts) await sleep(delayMs * i);
      }
    }
    throw lastErr;
  },

  list: (q: AuditListQuery) => auditRepository.list(q),
  listConfigChanges: (q: Pick<AuditListQuery, 'page' | 'limit'>) => auditRepository.list({ ...q, action: 'CONFIG_CHANGED' }),
};
