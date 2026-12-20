import { Router } from 'express';
import { requireAdmin, requireAdminOrInternal } from '../../middlewares/auth';
import { packageController } from './package.controller';

const router = Router();

router.get('/', requireAdmin, packageController.list);
// GET: Admin (JWT) hoặc service nội bộ (X-Internal-Api-Key). PUT: chỉ Admin.
router.get('/:membershipTier', requireAdminOrInternal, packageController.get);
router.put('/:membershipTier', requireAdmin, packageController.update);

export default router;
