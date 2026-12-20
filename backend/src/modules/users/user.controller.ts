import type { Request, Response } from 'express';
import { valid } from '../../common/validation';
import { actorOf } from '../../middlewares/auth';
import type { Role, Tier } from '../../integrations/contracts';
import type { ListUsersQuery } from './user.schema';
import { userService } from './user.service';

const targetId = (req: Request) => valid<{ userId: number }>(req, 'params').userId;

export const userController = {
  async list(req: Request, res: Response) {
    const { items, pagination } = await userService.list(valid<ListUsersQuery>(req, 'query'));
    res.json({ success: true, data: items, pagination });
  },

  async detail(req: Request, res: Response) {
    res.json({ success: true, data: await userService.getById(targetId(req)) });
  },

  async changeRole(req: Request, res: Response) {
    const { role } = valid<{ role: Role }>(req, 'body');
    const data = await userService.changeRole(actorOf(req), targetId(req), role);
    res.json({ success: true, message: 'Cập nhật vai trò thành công', data });
  },

  async lock(req: Request, res: Response) {
    const { reason } = valid<{ reason: string }>(req, 'body');
    const data = await userService.lock(actorOf(req), targetId(req), reason);
    res.json({ success: true, message: 'Khóa tài khoản thành công', data });
  },

  async unlock(req: Request, res: Response) {
    const { reason } = valid<{ reason: string }>(req, 'body');
    const data = await userService.unlock(actorOf(req), targetId(req), reason);
    res.json({ success: true, message: 'Mở khóa tài khoản thành công', data });
  },

  async changeMembership(req: Request, res: Response) {
    const b = valid<{ membershipTier: Tier; durationDays?: number; reason: string }>(req, 'body');
    const data = await userService.changeMembership(actorOf(req), targetId(req), b.membershipTier, b.durationDays, b.reason);
    res.json({ success: true, message: 'Cập nhật hạng thành viên thành công', data });
  },

  async remove(req: Request, res: Response) {
    const data = await userService.remove(actorOf(req), targetId(req));
    res.json({ success: true, message: 'Xóa tài khoản thành công', data });
  },
};
