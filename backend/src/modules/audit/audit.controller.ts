import type { Request, Response } from 'express';
import { buildPagination } from '../../common/http';
import { valid } from '../../common/validation';
import { auditService } from './audit.service';
import type { AuditListQuery } from './audit.types';

export const auditController = {
  async list(req: Request, res: Response) {
    const q = valid<AuditListQuery>(req, 'query');
    const { items, total } = await auditService.list(q);
    res.json({ success: true, data: items, pagination: buildPagination(q.page, q.limit, total) });
  },

  async configChanges(req: Request, res: Response) {
    const q = valid<Pick<AuditListQuery, 'page' | 'limit'>>(req, 'query');
    const { items, total } = await auditService.listConfigChanges(q);
    res.json({ success: true, data: items, pagination: buildPagination(q.page, q.limit, total) });
  },
};
