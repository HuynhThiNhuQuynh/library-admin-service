import { AppError } from '../../common/errors';
import { logger } from '../../common/logger';
import { auditService } from './audit.service';
import type { AuditAction } from './audit.types';

export interface Actor {
  id: number;
  ip: string | null;
  /** Access token của Admin đang thao tác, chuyển tiếp qua X-Admin-Access-Token khi gọi User Service. */
  token: string;
}

interface AuditedOperation<T> {
  actor: Actor;
  action: AuditAction;
  /** Thực hiện thay đổi tại User Service. */
  apply: () => Promise<T>;
  /** Hoàn tác thay đổi nếu không ghi được AuditLogs. */
  rollback: (applied: T) => Promise<void>;
  details: (applied: T) => string;
  /** Thông tin đối soát thủ công khi hoàn tác cũng lỗi. */
  context: Record<string, unknown>;
}

/**
 * UserDB và AdminDB là hai CSDL độc lập nên không gộp được một giao dịch:
 *   1. apply  -> User Service cập nhật
 *   2. ghi AuditLogs (thử 3 lần)
 *   3. ghi lỗi -> rollback -> 503 AUDIT_WRITE_FAILED
 *   4. rollback lỗi -> log CRITICAL + 500 AUDIT_INCONSISTENT
 */
export async function runAudited<T>(op: AuditedOperation<T>): Promise<T> {
  const applied = await op.apply();
  try {
    await auditService.writeWithRetry({
      userId: op.actor.id,
      action: op.action,
      ipAddress: op.actor.ip,
      details: op.details(applied),
    });
    return applied;
  } catch (auditErr) {
    logger.error({ err: auditErr, action: op.action }, 'Không ghi được AuditLogs, tiến hành hoàn tác');
    try {
      await op.rollback(applied);
    } catch (rollbackErr) {
      logger.fatal(
        {
          critical: true,
          err: rollbackErr,
          admin: op.actor.id,
          action: op.action,
          at: new Date().toISOString(),
          ...op.context,
        },
        'CRITICAL: không ghi được AuditLogs và hoàn tác thất bại - cần đối soát thủ công',
      );
      throw new AppError(500, 'AUDIT_INCONSISTENT', 'Thao tác chưa nhất quán, đã báo quản trị hệ thống');
    }
    throw new AppError(503, 'AUDIT_WRITE_FAILED', 'Không thể ghi nhật ký, thao tác đã được hoàn tác');
  }
}
