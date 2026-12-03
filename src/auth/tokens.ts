import { createHash, randomBytes } from 'crypto';

/** High-entropy opaque token (256 bits), URL-safe. Only its SHA-256 is stored. */
export function newOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
