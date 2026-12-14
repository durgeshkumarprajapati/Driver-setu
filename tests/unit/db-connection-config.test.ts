import { describe, expect, it } from 'vitest';
import { buildPgPoolConfig } from '@/shared/database/connection-config';

describe('buildPgPoolConfig', () => {
  it('uses no TLS for localhost by default', () => {
    const c = buildPgPoolConfig('postgresql://u:p@localhost:5434/db?schema=public');
    expect(c.ssl).toBeUndefined();
  });

  it('verifies certificates by default for remote hosts', () => {
    const c = buildPgPoolConfig('postgresql://u:p@db.example.com:5432/postgres');
    expect(c.ssl).toEqual({ rejectUnauthorized: true });
  });

  it('removes sslmode from the URL so it cannot override the ssl option', () => {
    const c = buildPgPoolConfig('postgresql://u:p@db.example.com:5432/postgres?sslmode=require', {
      sslMode: 'no-verify',
    });
    expect(c.connectionString).not.toContain('sslmode');
    expect(c.ssl).toEqual({ rejectUnauthorized: false });
  });

  it('supports a CA bundle and escaped newlines', () => {
    const c = buildPgPoolConfig('postgresql://u:p@db.example.com:5432/postgres', {
      sslMode: 'verify',
      ca: '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
    });
    expect(c.ssl).toEqual({
      ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
      rejectUnauthorized: true,
    });
  });

  it('honours sslmode=disable and keeps other query parameters', () => {
    const c = buildPgPoolConfig(
      'postgresql://u:p@db.example.com:5432/postgres?sslmode=disable&schema=public'
    );
    expect(c.ssl).toBeUndefined();
    expect(c.connectionString).toContain('schema=public');
  });

  it('keeps URL-encoded passwords intact', () => {
    const c = buildPgPoolConfig(
      'postgresql://postgres.abc:p%40ss%23w@pooler.supabase.com:6543/postgres'
    );
    expect(c.connectionString).toContain('p%40ss%23w');
  });
});
