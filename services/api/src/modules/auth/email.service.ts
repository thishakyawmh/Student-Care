import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

export type VerificationEmailPurpose = 'EMAIL_VERIFY' | 'PASSWORD_RESET';

let cachedTransporter: Transporter | null = null;
let cachedConfigKey = '';

function normalizeSmtpPassword(raw: string): string {
  const trimmed = raw.trim();
  // Google App Passwords are often copied as four 4-letter groups separated by spaces
  if (env.SMTP_HOST.toLowerCase().includes('gmail')) {
    return trimmed.replace(/\s+/g, '');
  }
  return trimmed;
}

/**
 * Returns true when non-test runtime has both SMTP username and password configured.
 */
export function isSmtpConfigured(): boolean {
  if (env.NODE_ENV === 'test') {
    return false;
  }
  return Boolean(env.SMTP_USER.trim() && env.SMTP_PASS.trim());
}

function getTransporter(): Transporter {
  const user = env.SMTP_USER.trim();
  const pass = normalizeSmtpPassword(env.SMTP_PASS);
  // Port 465 requires implicit TLS (secure: true); port 587 requires STARTTLS (secure: false)
  const effectiveSecure =
    env.SMTP_PORT === 465 ? true : env.SMTP_PORT === 587 ? false : env.SMTP_SECURE;
  const configKey = `${env.SMTP_HOST}:${env.SMTP_PORT}:${effectiveSecure}:${user}:${pass.length}`;

  if (cachedTransporter && cachedConfigKey === configKey) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: effectiveSecure,
    auth: {
      user,
      pass,
    },
  });
  cachedConfigKey = configKey;
  return cachedTransporter;
}

function buildVerificationEmailContent(params: {
  fullName?: string | null;
  code: string;
  purpose: VerificationEmailPurpose;
}): { subject: string; text: string; html: string } {
  const greetingName = params.fullName?.trim() || 'Parent';
  const isReset = params.purpose === 'PASSWORD_RESET';

  const subject = isReset
    ? 'Student Care - Password Reset Code'
    : 'Student Care - Verify Your Email Address';

  const headline = isReset ? 'Reset Your Parent Portal Password' : 'Verify Your Parent Account Email';
  const instruction = isReset
    ? 'Use the 6-digit security code below to reset your Student Care Parent Portal password.'
    : 'Enter the 6-digit verification code below in the Student Care mobile app to activate your parent account.';

  const text = [
    `Hello ${greetingName},`,
    '',
    instruction,
    '',
    `Your verification code: ${params.code}`,
    '',
    'This code expires in 15 minutes. If you did not request this email, you can safely ignore it.',
    '',
    'Student Care Platform',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; background-color: #f4f7fb; padding: 24px; color: #1f1f1f;">
      <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e7ee; padding: 28px;">
        <div style="font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #0b57d0; margin-bottom: 8px;">
          Student Care
        </div>
        <h2 style="margin: 0 0 12px; font-size: 20px; color: #1f1f1f;">${headline}</h2>
        <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: #444746;">
          Hello ${escapeHtml(greetingName)},
        </p>
        <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.5; color: #444746;">
          ${instruction}
        </p>
        <div style="background: #f0f4f9; border: 1px solid #d3e3fd; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
          <div style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0b57d0; font-family: 'Courier New', monospace;">
            ${escapeHtml(params.code)}
          </div>
        </div>
        <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #5f6368;">
          This code expires in <strong>15 minutes</strong>. If you did not request this, you can safely ignore this message.
        </p>
      </div>
    </div>
  `.trim();

  return { subject, text, html };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sends a 6-digit verification or password-reset email via configured SMTP.
 * When SMTP credentials are not configured, skips network delivery so local dev fallback still works.
 */
export async function sendParentVerificationEmail(params: {
  to: string;
  fullName?: string | null;
  code: string;
  purpose: VerificationEmailPurpose;
}): Promise<{ delivered: boolean }> {
  if (!isSmtpConfigured()) {
    logger.warn('SMTP credentials are not configured; skipping real email delivery.', {
      to: params.to,
      purpose: params.purpose,
    });
    return { delivered: false };
  }

  const transporter = getTransporter();
  const fromEmail = env.SMTP_FROM_EMAIL.trim() || env.SMTP_USER.trim();
  const from = `"${env.SMTP_FROM_NAME.trim() || 'Student Care'}" <${fromEmail}>`;
  const { subject, text, html } = buildVerificationEmailContent(params);

  try {
    const info = await transporter.sendMail({
      from,
      to: params.to,
      subject,
      text,
      html,
    });

    logger.info('Sent parent verification email via SMTP', {
      to: params.to,
      purpose: params.purpose,
      messageId: info.messageId,
    });

    return { delivered: true };
  } catch (err) {
    logger.error('Failed to send parent verification email via SMTP', {
      to: params.to,
      purpose: params.purpose,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

