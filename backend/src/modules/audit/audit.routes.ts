import { Router } from 'express';
import { Errors } from '../../common/errors';
import { validate } from '../../common/validation';
import { requireAdmin } from '../../middlewares/auth';
import { auditController } from './audit.controller';
import { auditListQuery, paginationQuery } from './audit.schema';

const router = Router();

router.use(requireAdmin);
// AuditLogs là append-only: chỉ cho phép đọc, mọi method khác trả 405.
router.use((req, _res, next) => (req.method === 'GET' || req.method === 'HEAD' ? next() : next(Errors.methodNotAllowed())));

router.get('/', validate({ query: auditListQuery }), auditController.list);
router.get('/config-changes', validate({ query: paginationQuery }), auditController.configChanges);

export default router;
