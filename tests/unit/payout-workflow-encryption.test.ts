import { afterEach, describe, expect, it } from 'vitest';
import {
  decryptField,
  encryptField,
  FieldEncryptionError,
} from '@/shared/security/field-encryption';

const SECRET = 'unit-test-secret-0123456789-abcdefghijklmnop';

describe('field encryption (AES-256-GCM)', () => {
  const original = process.env.SESSION_SECRET;
  afterEach(() => {
    if (original === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = original;
  });

  it('round-trips and uses the v1:iv:tag:ciphertext format', () => {
    const enc = encryptField('123456789012', { secret: SECRET });
    const parts = enc.split(':');
    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe('v1');
    expect(Buffer.from(parts[1]!, 'base64')).toHaveLength(12);
    expect(Buffer.from(parts[2]!, 'base64')).toHaveLength(16);
    expect(enc).not.toContain('123456789012');
    expect(decryptField(enc, { secret: SECRET })).toBe('123456789012');
  });

  it('produces different ciphertexts for the same plaintext (random IV)', () => {
    const a = encryptField('123456789012', { secret: SECRET });
    const b = encryptField('123456789012', { secret: SECRET });
    expect(a).not.toBe(b);
    expect(decryptField(a, { secret: SECRET })).toBe(decryptField(b, { secret: SECRET }));
  });

  it('detects tampering with the ciphertext, the tag and the IV', () => {
    const enc = encryptField('123456789012', { secret: SECRET });
    const [v, iv, tag, ct] = enc.split(':') as [string, string, string, string];
    const flip = (b64: string) => {
      const buf = Buffer.from(b64, 'base64');
      buf[0] = buf[0]! ^ 0xff;
      return buf.toString('base64');
    };
    for (const bad of [
      [v, iv, tag, flip(ct)],
      [v, iv, flip(tag), ct],
      [v, flip(iv), tag, ct],
    ]) {
      expect(() => decryptField(bad.join(':'), { secret: SECRET })).toThrow(FieldEncryptionError);
    }
  });

  it('rejects a wrong key and a different key label', () => {
    const enc = encryptField('123456789012', { secret: SECRET });
    expect(() => decryptField(enc, { secret: `${SECRET}-other` })).toThrow(FieldEncryptionError);
    expect(() => decryptField(enc, { secret: SECRET, label: 'other-purpose' })).toThrow(
      FieldEncryptionError
    );
  });

  it('rejects malformed payloads', () => {
    expect(() => decryptField('nope', { secret: SECRET })).toThrow(/format/);
    expect(() => decryptField('v2:a:b:c', { secret: SECRET })).toThrow(/format/);
    expect(() => decryptField('v1:AAAA:AAAA:AAAA', { secret: SECRET })).toThrow(
      FieldEncryptionError
    );
  });

  it('throws a clear error when SESSION_SECRET is missing or too short', () => {
    delete process.env.SESSION_SECRET;
    expect(() => encryptField('1')).toThrow(/SESSION_SECRET/);
    process.env.SESSION_SECRET = 'short';
    expect(() => encryptField('1')).toThrow(/SESSION_SECRET/);
  });

  it('reads SESSION_SECRET from the environment when no secret is passed', () => {
    process.env.SESSION_SECRET = SECRET;
    expect(decryptField(encryptField('9876543210'))).toBe('9876543210');
  });
});
