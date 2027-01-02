import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

// Load .env from current working dir or monorepo root if available
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const envBoolean = (defaultValue: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((val) => {
      if (val === undefined) return defaultValue;
      if (typeof val === 'boolean') return val;
      const normalized = val.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
      if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === '') {
        return false;
      }
      return Boolean(val);
    });

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  DEFAULT_TIMEZONE: z.string().default('Asia/Colombo'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  // Primary Supabase / PostgreSQL Connection
  DATABASE_URL: z.string().optional(),
  DB_SCHEMA_CONTROL: z
    .string()
    .regex(/^[a-z_][a-z0-9_]{0,62}$/, 'DB_SCHEMA_CONTROL must be a valid PostgreSQL identifier')
    .default('control'),
  DB_SSL: envBoolean(false),
  DB_POOL_MAX: z.coerce.number().int().positive().default(15),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),

  // Discrete PostgreSQL parameters (fallback if DATABASE_URL is not supplied)
  CONTROL_DB_HOST: z.string().default('localhost'),
  CONTROL_DB_PORT: z.coerce.number().int().positive().default(5432),
  CONTROL_DB_NAME: z.string().default('postgres'),
  CONTROL_DB_USER: z.string().default('postgres'),
  CONTROL_DB_PASSWORD: z.string().default(''),
  CONTROL_DB_SSL: envBoolean(false),
  CONTROL_DB_POOL_MAX: z.coerce.number().int().positive().default(10),

  // Authentication & JWT Secrets
  JWT_SECRET: z.string().min(16).default('local-dev-jwt-secret-change-in-env'),
  JWT_EXPIRES_IN: z.string().default('1d'),
  REFRESH_TOKEN_SECRET: z.string().min(16).default('local-dev-refresh-secret-change-in-env'),
  REFRESH_TOKEN_EXPIRES_IN: z.string().default('7d'),

  // Email / SMTP Delivery (Gmail SMTP via Nodemailer)
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: envBoolean(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM_NAME: z.string().default('Student Care'),
  SMTP_FROM_EMAIL: z.string().optional().default(''),

  // Allowed CORS Origins (Platform Admin :3000, School Admin :3001, Expo :8081)
  ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:3000,http://localhost:3001,http://localhost:8081')
    .transform((val) => val.split(',').map((origin) => origin.trim())),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(customEnv?: Record<string, unknown>): EnvConfig {
  const source = customEnv ?? process.env;
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const errorIssues = result.error.issues
      .map((i) => `[${i.path.join('.')}] ${i.message}`)
      .join(', ');
    throw new Error(`Environment configuration validation error: ${errorIssues}`);
  }

  return result.data;
}

export const env = validateEnv();
