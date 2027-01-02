import { Router, Request, Response } from 'express';
import { ApiResponse, HealthCheckResponse } from '@student-care/shared-types';
import { env } from '../config/env';
import { dbManager } from '../database/connection-manager';

export const healthRouter = Router();

healthRouter.get('/', (_req: Request, res: Response) => {
  const healthData: HealthCheckResponse = {
    status: 'ok',
    service: 'student-care-api',
    version: '1.0.0',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    timezone: env.DEFAULT_TIMEZONE,
  };

  const response: ApiResponse<HealthCheckResponse> = {
    success: true,
    data: healthData,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(response);
});

healthRouter.get('/db', async (_req: Request, res: Response) => {
  try {
    const start = Date.now();
    await dbManager.withControlSchema(async (client) => {
      await client.query('SELECT 1');
    });
    res.status(200).json({
      success: true,
      data: {
        status: 'connected',
        controlSchema: env.DB_SCHEMA_CONTROL,
        latencyMs: Date.now() - start,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      success: false,
      error: {
        code: 'DB_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Database connection check failed.',
      },
      timestamp: new Date().toISOString(),
    });
  }
});
