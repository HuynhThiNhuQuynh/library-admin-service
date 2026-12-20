import { AppError, Errors } from '../../common/errors';
import { buildPagination } from '../../common/http';
import { borrowClient, userClient } from '../../integrations/clients';
import type { Role, Tier, UpstreamUser } from '../../integrations/contracts';
import { runAudited, type Actor } from '../audit/audited-operation';
import { packageRepository } from '../packages/package.repository';
import { up } from './upstream-errors';
import type { ListUsersQuery } from './user.schema';

const DAY_MS = 86_400_000;

function assertNotSelf(actor: Actor, targetId: number) {
  // So sánh userId trong JWT với tài khoản đích ngay tại máy chủ, không tin dữ liệu từ giao diện.
  if (actor.id === targetId) throw Errors.selfOperation();
}

function assertNotDeleted(user: UpstreamUser) {
  if (user.status === 'DELETED') throw new AppError(409, 'STATUS_CONFLICT', 'Tài khoản đã bị xóa');
}

export const userService = {
  async list(q: ListUsersQuery) {
    const { data, pagination } = await up(() =>
      userClient.list({ keyword: q.keyword, membershipTier: q.membershipTier, page: q.page, limit: q.limit }),
    );
    return { items: data, pagination: buildPagination(q.page, q.limit, pagination.total) };
  },

  getById: (id: number) => up(() => userClient.getById(id)),

  async changeRole(actor: Actor, targetId: number, role: Role) {
    assertNotSelf(actor, targetId);
    const user = await up(() => userClient.getById(targetId));
    assertNotDeleted(user);
    if (user.role === role) throw new AppError(409, 'ROLE_UNCHANGED', 'Tài khoản đã có vai trò này');

    const result = await runAudited({
      actor,
      action: 'ROLE_CHANGED',
      apply: () => up(() => userClient.changeRole(targetId, role, actor.token)),
      rollback: async () => void (await userClient.changeRole(targetId, user.role, actor.token)),
      details: (r) => `TargetUserId=${targetId}; OldRole=${r.oldRole}; NewRole=${r.newRole}`,
      context: { targetUserId: targetId, oldValue: user.role, newValue: role },
    });
    return { userId: targetId, oldRole: result.oldRole, newRole: result.newRole, revokedSessions: result.revokedSessions };
  },

  async lock(actor: Actor, targetId: number, reason: string) {
    assertNotSelf(actor, targetId);
    const user = await up(() => userClient.getById(targetId));
    if (user.status !== 'ACTIVE') {
      throw new AppError(409, 'STATUS_CONFLICT', 'Tài khoản không ở trạng thái có thể khóa');
    }
    const result = await runAudited({
      actor,
      action: 'ACCOUNT_BANNED',
      apply: () => up(() => userClient.changeStatus(targetId, 'BANNED', actor.token)),
      rollback: async () => void (await userClient.changeStatus(targetId, 'ACTIVE', actor.token)),
      details: () => `TargetUserId=${targetId}; Reason=${reason}`,
      context: { targetUserId: targetId, oldValue: 'ACTIVE', newValue: 'BANNED', reason },
    });
    return { userId: targetId, oldStatus: result.oldStatus, newStatus: result.newStatus, revokedSessions: result.revokedSessions };
  },

  async unlock(actor: Actor, targetId: number, reason: string) {
    const user = await up(() => userClient.getById(targetId));
    if (user.status !== 'BANNED') {
      throw new AppError(409, 'STATUS_CONFLICT', 'Tài khoản không ở trạng thái có thể mở khóa');
    }
    const result = await runAudited({
      actor,
      action: 'ACCOUNT_UNBANNED',
      apply: () => up(() => userClient.changeStatus(targetId, 'ACTIVE', actor.token)),
      rollback: async () => void (await userClient.changeStatus(targetId, 'BANNED', actor.token)),
      details: () => `TargetUserId=${targetId}; Reason=${reason}`,
      context: { targetUserId: targetId, oldValue: 'BANNED', newValue: 'ACTIVE', reason },
    });
    return { userId: targetId, oldStatus: result.oldStatus, newStatus: result.newStatus };
  },

  async changeMembership(actor: Actor, targetId: number, tier: Tier, durationDays: number | undefined, reason: string) {
    const user = await up(() => userClient.getById(targetId));
    if (user.role !== 'READER' || user.status === 'DELETED') {
      throw new AppError(409, 'MEMBERSHIP_NOT_ALLOWED', 'Chỉ đổi hạng thành viên cho tài khoản độc giả (READER) chưa bị xóa');
    }
    if (user.membershipTier === tier) {
      throw new AppError(409, 'TIER_UNCHANGED', `Tài khoản đã ở hạng ${tier}`);
    }

    let days: number | null = null;
    let vipExpiredAt: string | null = null;
    if (tier === 'VIP') {
      // Bỏ trống durationDays -> dùng DurationDays của gói VIP trong MembershipPackages.
      days = durationDays ?? (await packageRepository.findByTier('VIP'))?.durationDays ?? null;
      if (days === null) throw Errors.packageNotFound();
      vipExpiredAt = new Date(Date.now() + days * DAY_MS).toISOString();
    }

    const result = await runAudited({
      actor,
      action: 'MEMBERSHIP_CHANGED',
      apply: () => up(() => userClient.changeMembership(targetId, tier, vipExpiredAt, actor.token)),
      rollback: async () => void (await userClient.changeMembership(targetId, user.membershipTier, user.vipExpiredAt, actor.token)),
      details: (r) =>
        [
          `TargetUserId=${targetId}`,
          `OldTier=${r.oldTier}`,
          `NewTier=${r.newTier}`,
          ...(days !== null ? [`DurationDays=${days}`] : []),
          `Reason=${reason}`,
        ].join('; '),
      context: { targetUserId: targetId, oldValue: user.membershipTier, newValue: tier, reason },
    });
    return { userId: targetId, oldTier: result.oldTier, newTier: result.newTier, vipExpiredAt: result.vipExpiredAt };
  },

  async remove(actor: Actor, targetId: number) {
    assertNotSelf(actor, targetId);
    const user = await up(() => userClient.getById(targetId));
    assertNotDeleted(user);

    const unreturned = await up(() => borrowClient.countUnreturned(targetId));
    if (unreturned > 0) {
      throw new AppError(409, 'HAS_UNRETURNED_BORROWS', `Không thể xóa do người dùng còn ${unreturned} phiếu mượn chưa trả`);
    }

    const result = await runAudited({
      actor,
      action: 'ACCOUNT_DELETED',
      apply: () => up(() => userClient.changeStatus(targetId, 'DELETED', actor.token)),
      rollback: async () => void (await userClient.changeStatus(targetId, user.status, actor.token)),
      details: () => `TargetUserId=${targetId}`,
      context: { targetUserId: targetId, oldValue: user.status, newValue: 'DELETED' },
    });
    return { userId: targetId, newStatus: result.newStatus, revokedSessions: result.revokedSessions };
  },
};
