import { Router } from 'express';
import { requireAdmin } from '../../middlewares/auth';

export const ROLES = ['READER', 'LIBRARIAN', 'ADMIN'] as const;

const router = Router();
// Danh sách role cố định theo đặc tả, không ghi DB.
router.get('/', requireAdmin, (_req, res) => {
  res.json({ success: true, data: ROLES });
});

export default router;
