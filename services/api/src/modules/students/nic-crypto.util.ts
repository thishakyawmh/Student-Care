import crypto from 'node:crypto';
import { env } from '../../config/env';

function getKeyMaterial(): Buffer {
  // Derive a 32-byte key from JWT_SECRET so no extra env var is required in dev
  return crypto.createHash('sha256').update(env.JWT_SECRET).digest();
}

/**
 * Computes a deterministic HMAC-SHA256 hash of a normalized NIC for unique lookups.
 */
export function hashNic(nic: string): string {
  const normalized = nic.trim().toUpperCase();
  return crypto.createHmac('sha256', getKeyMaterial()).update(normalized).digest('hex');
}

/**
 * Encrypts a normalized NIC using AES-256-GCM (iv:tag:ciphertext in hex).
 */
export function encryptNic(nic: string): string {
  const normalized = nic.trim().toUpperCase();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKeyMaterial(), iv);
  const encrypted = Buffer.concat([cipher.update(normalized, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}
