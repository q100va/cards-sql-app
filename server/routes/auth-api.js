import { Router } from 'express';
import { RolePermission } from '../models/index.js';
import { requireAuth } from '../middlewares/check-auth.js';
import { getAdministratorRoleId } from '../security/administrator-authority.js';
import { isAdministratorOnlyOperation, ordinaryMatrixLockedCodes } from '../shared/operations.js';

const router = Router();

router.get(
  '/permissions',
  requireAuth,
  async (req, res, next) => {
    try {
      const roleId = req.user?.roleId;

      if (!roleId) {
        return res.status(401).send({
          code: 'ERRORS.UNAUTHORIZED',
          data: null,
        });
      }

      const rows = await RolePermission.findAll({
        where: { roleId },
        attributes: [
          'id',
          'name',
          'access',
          'disabled',
          'roleId',
        ],
        order: [['name', 'ASC']],
        raw: true,
      });

      const administrator = rows.some(row => row.access && isAdministratorOnlyOperation(row.name)) &&
        roleId === await getAdministratorRoleId();
      const list = rows.map((row) => ({
        id: row.id,
        operation: row.name,
        access: row.access && (administrator || !isAdministratorOnlyOperation(row.name)),
        disabled: row.disabled || (!administrator && ordinaryMatrixLockedCodes.has(row.name)),
        roleId: row.roleId,
      }));

      return res.status(200).send({
        data: list,
      });
    } catch (error) {
      error.code =
        error.code ??
        'ERRORS.DATA_FETCH_FAILED';

      next(error);
    }
  },
);

export default router;
