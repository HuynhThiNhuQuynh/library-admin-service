import { Router } from 'express';
import auditRoutes from './modules/audit/audit.routes';
import dashboardRoutes from './modules/dashboard/dashboard.routes';
import packageRoutes from './modules/packages/package.routes';
import roleRoutes from './modules/roles/role.routes';
import userRoutes from './modules/users/user.routes';

/** Toàn bộ API của Admin Service, mount tại /api/v1/admin. */
export const adminRouter = Router();
adminRouter.use('/users', userRoutes);
adminRouter.use('/roles', roleRoutes);
adminRouter.use('/packages', packageRoutes);
adminRouter.use('/dashboard', dashboardRoutes);
adminRouter.use('/audit-logs', auditRoutes);
