import { fetchWithRetry } from '@/shared/http/fetch-with-retry';
import {
  assertValidStorageKey,
  StorageError,
  type PrivateFileStorage,
} from '@/shared/storage/private-file-storage';

export interface SupabasePrivateOptions {
  url: string;
  serviceRoleKey: string;
  bucket: string;
  timeoutMs?: number;
  retries?: number;
}

/**
 * Supabase Storage via its REST API using the SERVICE ROLE key (server-side only).
 * The bucket must be PRIVATE. Only the authenticated object endpoints are used; no public or signed URL is
 * ever built, and the key is only sent in request headers (never logged, never in an error message).
 */
export class SupabasePrivateFileStorage implements PrivateFileStorage {
  readonly provider = 'supabase-private';
  private readonly base: string;
  private readonly bucket: string;
  private readonly key: string;
  private readonly timeoutMs: number;
  private readonly retries: number;

  constructor(options: SupabasePrivateOptions) {
    if (!options.url || !options.serviceRoleKey) {
      throw new StorageError(
        'NOT_CONFIGURED',
        'STORAGE_PROVIDER=supabase-private requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
      );
    }
    this.base = options.url.replace(/\/+$/, '');
    this.bucket = options.bucket;
    this.key = options.serviceRoleKey;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.retries = options.retries ?? 1;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.key}`, apikey: this.key, ...extra };
  }

  private objectUrl(key: string): string {
    assertValidStorageKey(key);
    const encoded = key.split('/').map(encodeURIComponent).join('/');
    return `${this.base}/storage/v1/object/${encodeURIComponent(this.bucket)}/${encoded}`;
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchWithRetry(url, init, { timeoutMs: this.timeoutMs, retries: this.retries });
    } catch {
      throw new StorageError('UPSTREAM', 'Supabase Storage is unreachable or timed out');
    }
  }

  private async isNotFound(res: Response): Promise<boolean> {
    if (res.status === 404) return true;
    if (res.status !== 400) return false;
    const text = await res.text().catch(() => '');
    return /not[_ ]found/i.test(text);
  }

  private upstream(action: string, res: Response): StorageError {
    const hint =
      res.status === 401 || res.status === 403
        ? ' (check SUPABASE_SERVICE_ROLE_KEY)'
        : res.status === 404
          ? ' (check that the bucket exists)'
          : '';
    return new StorageError(
      'UPSTREAM',
      `Supabase Storage ${action} failed with HTTP ${res.status}${hint}`,
      {
        upstreamStatus: res.status,
      }
    );
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const res = await this.request(this.objectUrl(key), {
      method: 'POST',
      headers: this.headers({ 'Content-Type': contentType, 'x-upsert': 'false' }),
      body: bytes as unknown as BodyInit,
    });
    if (res.ok) return;
    const text = await res.text().catch(() => '');
    if (res.status === 409 || /duplicate|already exists/i.test(text)) {
      throw new StorageError('ALREADY_EXISTS', 'Object already exists');
    }
    throw this.upstream('upload', res);
  }

  async get(key: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    const res = await this.request(this.objectUrl(key), { method: 'GET', headers: this.headers() });
    if (res.ok) {
      const buf = new Uint8Array(await res.arrayBuffer());
      return {
        bytes: buf,
        contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      };
    }
    if (await this.isNotFound(res)) throw new StorageError('NOT_FOUND', 'Stored file not found');
    throw this.upstream('download', res);
  }

  async delete(key: string): Promise<void> {
    assertValidStorageKey(key);
    const res = await this.request(
      `${this.base}/storage/v1/object/${encodeURIComponent(this.bucket)}`,
      {
        method: 'DELETE',
        headers: this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefixes: [key] }),
      }
    );
    if (res.ok) return;
    throw this.upstream('delete', res);
  }

  /**
   * Looks the object up in the bucket listing (database-backed). A GET of the object itself can keep
   * answering 200 for a short while after a delete because Supabase serves objects through a CDN,
   * so it must not be used to decide whether a file still exists.
   */
  async exists(key: string): Promise<boolean> {
    assertValidStorageKey(key);
    const slash = key.lastIndexOf('/');
    const prefix = slash >= 0 ? key.slice(0, slash) : '';
    const name = slash >= 0 ? key.slice(slash + 1) : key;
    const res = await this.request(
      `${this.base}/storage/v1/object/list/${encodeURIComponent(this.bucket)}`,
      {
        method: 'POST',
        headers: this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefix, search: name, limit: 100, offset: 0 }),
      }
    );
    if (!res.ok) throw this.upstream('lookup', res);
    const items = (await res.json().catch(() => [])) as Array<{ name?: string }>;
    return Array.isArray(items) && items.some((item) => item.name === name);
  }
}
