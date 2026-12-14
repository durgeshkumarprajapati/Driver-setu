import type { PoolConfig } from 'pg';

export type DatabaseSslMode = 'disable' | 'verify' | 'no-verify';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'host.docker.internal']);

/**
 * Builds the `pg` pool configuration for a PostgreSQL URL with an explicit TLS policy.
 *
 * `pg` lets a `sslmode=` query parameter in the URL override the `ssl` option, which breaks hosted
 * databases whose certificate chain is not in Node's trust store (Supabase poolers). So `sslmode` is removed
 * from the URL and TLS is configured here:
 *  - mode "disable":   no TLS (default for localhost / Docker only)
 *  - mode "verify":    TLS with full certificate verification (default for remote hosts); pass the provider's
 *                      CA bundle in `ca` when it is not publicly trusted
 *  - mode "no-verify": TLS encrypted but the server certificate is not verified (use for Supabase unless a CA is set)
 */
export function buildPgPoolConfig(
  databaseUrl: string,
  options: { sslMode?: DatabaseSslMode; ca?: string } = {}
): PoolConfig {
  const url = new URL(databaseUrl);
  const urlMode = url.searchParams.get('sslmode');
  url.searchParams.delete('sslmode');

  const isLocal = LOCAL_HOSTS.has(url.hostname);
  const mode: DatabaseSslMode =
    options.sslMode ?? (urlMode === 'disable' || isLocal ? 'disable' : 'verify');

  const config: PoolConfig = { connectionString: url.toString() };
  if (mode === 'verify') {
    config.ssl = options.ca
      ? { ca: options.ca.replace(/\\n/g, '\n'), rejectUnauthorized: true }
      : { rejectUnauthorized: true };
  } else if (mode === 'no-verify') {
    config.ssl = { rejectUnauthorized: false };
  }
  return config;
}
