import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Field-level encryption for sensitive values stored in the database (bank account numbers).
 *
 * AES-256-GCM, key derived with HKDF-SHA256 from SESSION_SECRET using a purpose-specific `info`
 * label so the key is never the session key itself. Stored format: `v1:<iv>:<tag>:<ciphertext>`,
 * each part base64. A fresh random 12-byte IV is used for every encryption.
 *
 * Rotating SESSION_SECRET makes existing ciphertexts undecryptable: drivers would have to re-enter
 * their account. That trade-off is documented in docs/PAYOUT_WORKFLOW.md.
 */
export const PAYOUT_ACCOUNT_KEY_LABEL = 'payout-account-v1';

const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HKDF_SALT = 'driversetu-field-encryption';

export class FieldEncryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FieldEncryptionError';
  }
}

function deriveKey(secret: string | undefined, label: string): Buffer {
  const raw = secret ?? process.env.SESSION_SECRET;
  if (!raw || raw.length < 32) {
    throw new FieldEncryptionError(
      'SESSION_SECRET (at least 32 characters) is required to encrypt or decrypt payout account details'
    );
  }
  return Buffer.from(hkdfSync('sha256', raw, HKDF_SALT, label, 32));
}

export function encryptField(
  plaintext: string,
  options: { secret?: string; label?: string } = {}
): string {
  const key = deriveKey(options.secret, options.label ?? PAYOUT_ACCOUNT_KEY_LABEL);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    iv.toString('base64'),
    tag.toString('base64'),
    ciphertext.toString('base64'),
  ].join(':');
}

export function decryptField(
  payload: string,
  options: { secret?: string; label?: string } = {}
): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new FieldEncryptionError('Unsupported encrypted field format');
  }
  const key = deriveKey(options.secret, options.label ?? PAYOUT_ACCOUNT_KEY_LABEL);
  const iv = Buffer.from(parts[1]!, 'base64');
  const tag = Buffer.from(parts[2]!, 'base64');
  const ciphertext = Buffer.from(parts[3]!, 'base64');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new FieldEncryptionError('Encrypted field is malformed');
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new FieldEncryptionError('Encrypted field failed authentication (tampered or wrong key)');
  }
}
