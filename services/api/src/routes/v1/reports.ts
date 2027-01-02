import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import {
    academicSummaryQuerySchema,
    attendanceSummaryQuerySchema,
} from '../../modules/reports/reports.schema';
import {
    getAcademicSummary,
    getAttendanceSummary,
} from '../../modules/reports/reports.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

const router = Router();

router.use(authenticate, requireRealm('SCHOOL'), tenantContext);

router.get(
    '/attendance-summary',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(attendanceSummaryQuerySchema, req.query);
        const result = await getAttendanceSummary(req, query);

        if (result.format === 'csv' && 'csv' in result) {
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader(
                'Content-Disposition',
                `attachment; filename="attendance-summary-${query.from}-to-${query.to}.csv"`
            );
            res.status(200).send(result.csv);
            return;
        }

        sendSuccess(res, 200, result);
    })
);

router.get(
    '/academic-summary',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(academicSummaryQuerySchema, req.query);
        const result = await getAcademicSummary(req, query);

        if (result.format === 'csv' && 'csv' in result) {
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader(
                'Content-Disposition',
                'attachment; filename="academic-summary.csv"'
            );
            res.status(200).send(result.csv);
            return;
        }

        sendSuccess(res, 200, result);
    })
);

export default router;