import express, { Application } from 'express';
import cors from 'cors';
import { env } from './config/env';
import { healthRouter } from './routes/health';
import { authRouter } from './routes/v1/auth';
import { platformRouter } from './routes/v1/platform';
import { notFoundHandler } from './middleware/not-found';
import { errorHandler } from './middleware/error-handler';
import schoolSettingsRoutes from './routes/v1/school-settings';
import staffRoutes from './routes/v1/staff';
import studentRoutes from './routes/v1/students';
import guardianRoutes from './routes/v1/guardians';
import academicsRoutes from './routes/v1/academics';
import assessmentsRoutes from './routes/v1/assessments';
import { devicesAdminRouter, deviceGateRouter } from './routes/v1/devices';
import attendanceRoutes from './routes/v1/attendance';
import noticesRoutes from './routes/v1/notices';
import reportsRoutes from './routes/v1/reports';
import parentRoutes from './routes/v1/parent';

export function createApp(): Application {
  const app = express();

  // Security and parsing middleware
  app.use(
    cors({
      origin: env.ALLOWED_ORIGINS,
      credentials: true,
    })
  );
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Routes
  app.use('/health', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/platform', platformRouter);
  app.use('/api/v1/school-settings', schoolSettingsRoutes);
  app.use('/api/v1/staff', staffRoutes);
  app.use('/api/v1/students', studentRoutes);
  app.use('/api/v1/guardians', guardianRoutes);
  app.use('/api/v1/academics', academicsRoutes);
  app.use('/api/v1/assessments', assessmentsRoutes);
  app.use('/api/v1/devices', devicesAdminRouter);
  app.use('/api/v1/device-gate', deviceGateRouter);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/notices', noticesRoutes);
  app.use('/api/v1/reports', reportsRoutes);
  app.use('/api/v1/parent', parentRoutes);

  // Catch 404
  app.use(notFoundHandler);

  // Central Error Handler
  app.use(errorHandler);

  return app;
}

export const app = createApp();
