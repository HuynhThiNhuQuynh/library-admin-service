import type { Request, Response } from 'express';
import { actorOf } from '../../middlewares/auth';
import { packageService } from './package.service';

export const packageController = {
  async list(_req: Request, res: Response) {
    res.json({ success: true, data: await packageService.list() });
  },

  async get(req: Request, res: Response) {
    res.json({ success: true, data: await packageService.get(req.params.membershipTier) });
  },

  async update(req: Request, res: Response) {
    const result = await packageService.update(req.params.membershipTier, req.body, actorOf(req));
    res.json({
      success: true,
      message: result.changes.length ? 'Cập nhật cấu hình thành công' : 'Không có thay đổi nào cần lưu',
      data: { membershipTier: result.membershipTier, version: result.version, changes: result.changes },
    });
  },
};
