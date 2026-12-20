import { z } from 'zod';
import { intField, issue, paginationShape } from '../../common/validation';
import { roleEnum, tierEnum } from '../../integrations/contracts';

const REASON_MAX = 500;

const reason = z.unknown().optional().superRefine((v, ctx) => {
  if (typeof v !== 'string' || v.trim().length === 0) return issue(ctx, 'REASON_REQUIRED', 'Vui lòng nhập lý do');
  if (v.trim().length > REASON_MAX) issue(ctx, 'REASON_INVALID', `Lý do tối đa ${REASON_MAX} ký tự`);
}).transform((v) => (v as string).trim().replace(/\s+/g, ' '));

export const userIdParams = z.object({
  userId: z.unknown().optional().superRefine((v, ctx) => {
    if (typeof v !== 'string' || !/^\d+$/.test(v) || Number(v) < 1) issue(ctx, 'USER_ID_INVALID', 'userId phải là số nguyên dương');
  }).transform((v) => Number(v)),
});

export const listUsersQuery = z.object({
  ...paginationShape,
  keyword: z.unknown().optional().transform((v) => (typeof v === 'string' ? v.trim().slice(0, 100) : undefined)),
  membershipTier: z
    .unknown()
    .optional()
    .superRefine((v, ctx) => {
      if (v === undefined || v === '') return;
      if (!tierEnum.safeParse(v).success) issue(ctx, 'TIER_INVALID', 'Hạng thành viên không hợp lệ');
    })
    .transform((v) => (v === undefined || v === '' ? undefined : (v as 'FREE' | 'VIP'))),
});

export const changeRoleBody = z.object({
  role: z.unknown().optional().superRefine((v, ctx) => {
    if (!roleEnum.safeParse(v).success) issue(ctx, 'ROLE_INVALID', 'Role không hợp lệ');
  }).transform((v) => v as z.infer<typeof roleEnum>),
});

export const reasonBody = z.object({ reason });

export const membershipBody = z.object({
  membershipTier: z.unknown().optional().superRefine((v, ctx) => {
    if (!tierEnum.safeParse(v).success) issue(ctx, 'TIER_INVALID', 'Hạng thành viên không hợp lệ');
  }).transform((v) => v as 'FREE' | 'VIP'),
  durationDays: intField({
    min: 1,
    max: 365,
    errorCode: 'DURATION_INVALID',
    message: 'Số ngày hiệu lực VIP phải là số nguyên từ 1 đến 365',
    optional: true,
  }),
  reason,
});

/** Kiểu sau khi đã chuẩn hóa (page/limit luôn có giá trị nhờ default). */
export interface ListUsersQuery {
  page: number;
  limit: number;
  keyword?: string;
  membershipTier?: 'FREE' | 'VIP';
}
