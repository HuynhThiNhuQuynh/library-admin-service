import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../common/http';
import { issue, validate, valid } from '../../common/validation';
import { requireAdmin } from '../../middlewares/auth';
import { buildDashboard } from './dashboard.service';
import { MIN_ANCHOR, parseAnchorDate, PERIODS, todayVN, type Period } from './period';

const query = z.object({
  period: z
    .unknown()
    .optional()
    .superRefine((v, ctx) => {
      if (v === undefined || v === '') return;
      if (typeof v !== 'string' || !(PERIODS as readonly string[]).includes(v.toUpperCase())) {
        issue(ctx, 'PERIOD_INVALID', 'period không hợp lệ');
      }
    })
    .transform((v): Period => (typeof v === 'string' && v ? (v.toUpperCase() as Period) : 'MONTH')),
  /** Một ngày bất kỳ nằm trong kỳ cần xem (YYYY-MM-DD, giờ VN). Bỏ trống = hôm nay. */
  date: z
    .unknown()
    .optional()
    .superRefine((v, ctx) => {
      if (v === undefined || v === '') return;
      const ms = typeof v === 'string' ? parseAnchorDate(v) : null;
      if (ms === null) return issue(ctx, 'DATE_INVALID', 'date không hợp lệ, định dạng YYYY-MM-DD');
      if (ms > parseAnchorDate(todayVN())!) return issue(ctx, 'DATE_INVALID', 'date không được sau ngày hôm nay');
      if (ms < parseAnchorDate(MIN_ANCHOR)!) return issue(ctx, 'DATE_INVALID', 'date không được trước 01/01/2000');
    })
    .transform((v): string | undefined => (typeof v === 'string' && v ? v : undefined)),
});

const router = Router();

router.get(
  '/',
  requireAdmin,
  validate({ query }),
  asyncHandler(async (req, res) => {
    const { period, date } = valid<{ period: Period; date: string | undefined }>(req, 'query');
    res.json(await buildDashboard(period, new Date(), date));
  }),
);

export default router;
