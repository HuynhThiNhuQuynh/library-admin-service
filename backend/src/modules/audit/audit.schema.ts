import { z } from 'zod';
import { intField, issue, paginationShape } from '../../common/validation';
import { AUDIT_ACTIONS } from './audit.types';

export const paginationQuery = z.object(paginationShape);

export const auditListQuery = z.object({
  ...paginationShape,
  userId: intField({
    min: 1,
    errorCode: 'PAGINATION_INVALID',
    message: 'userId phải là số nguyên dương',
    optional: true,
  }),
  action: z
    .unknown()
    .optional()
    .superRefine((v, ctx) => {
      if (v === undefined || v === '') return;
      if (typeof v !== 'string' || !(AUDIT_ACTIONS as readonly string[]).includes(v)) {
        issue(ctx, 'ACTION_INVALID', 'Action không hợp lệ');
      }
    })
    .transform((v) => (v === undefined || v === '' ? undefined : (v as (typeof AUDIT_ACTIONS)[number]))),
});
