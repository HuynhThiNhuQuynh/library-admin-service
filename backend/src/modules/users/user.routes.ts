import { Router } from 'express';
import { validate } from '../../common/validation';
import { requireAdmin } from '../../middlewares/auth';
import { userController } from './user.controller';
import { changeRoleBody, listUsersQuery, membershipBody, reasonBody, userIdParams } from './user.schema';

const router = Router();
router.use(requireAdmin);

router.get('/', validate({ query: listUsersQuery }), userController.list);
router.get('/:userId', validate({ params: userIdParams }), userController.detail);
router.put('/:userId/role', validate({ params: userIdParams, body: changeRoleBody }), userController.changeRole);
router.post('/:userId/lock', validate({ params: userIdParams, body: reasonBody }), userController.lock);
router.post('/:userId/unlock', validate({ params: userIdParams, body: reasonBody }), userController.unlock);
router.put('/:userId/membership', validate({ params: userIdParams, body: membershipBody }), userController.changeMembership);
router.delete('/:userId', validate({ params: userIdParams }), userController.remove);

export default router;
