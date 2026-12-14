import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  assertValidStorageKey,
  StorageError,
  type PrivateFileStorage,
} from '@/shared/storage/private-file-storage';

export interface LocalPrivateOptions {
  rootDir?: string;
  appEnvironment: string;
  /** Value of process.env.VERCEL (any non-empty value means a Vercel runtime). */
  vercel?: string;
}

/**
 * Development/test only. Files live under `<cwd>/.private-uploads/` (git-ignored).
 * Refuses to run in production or on Vercel (read-only / ephemeral filesystem).
 */
export class LocalPrivateFileStorage implements PrivateFileStorage {
  readonly provider = 'local-private';
  private readonly root: string;

  constructor(options: LocalPrivateOptions) {
    if (options.appEnvironment === 'production' || options.vercel) {
      throw new StorageError(
        'REFUSED',
        'STORAGE_PROVIDER=local-private is for development and tests only and cannot run in production or on Vercel (the filesystem is read-only/ephemeral). Set STORAGE_PROVIDER=supabase-private with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
      );
    }
    // Dev/test-only provider (refused on Vercel above): tell Turbopack not to trace the whole project.
    this.root = path.resolve(
      /*turbopackIgnore: true*/ options.rootDir ??
        path.join(/*turbopackIgnore: true*/ process.cwd(), '.private-uploads')
    );
  }

  private resolve(key: string): string {
    assertValidStorageKey(key);
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) {
      throw new StorageError('INVALID_KEY', 'Invalid storage object key');
    }
    return full;
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const file = this.resolve(key);
    await mkdir(path.dirname(file), { recursive: true });
    try {
      await writeFile(file, bytes, { flag: 'wx' });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new StorageError('ALREADY_EXISTS', 'Object already exists');
      }
      throw new StorageError('UPSTREAM', 'Local storage write failed');
    }
    await writeFile(`${file}.meta`, contentType, 'utf8');
  }

  async get(key: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    const file = this.resolve(key);
    try {
      const [bytes, contentType] = await Promise.all([
        readFile(file),
        readFile(`${file}.meta`, 'utf8').catch(() => 'application/octet-stream'),
      ]);
      return { bytes: new Uint8Array(bytes), contentType };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new StorageError('NOT_FOUND', 'Stored file not found');
      }
      throw new StorageError('UPSTREAM', 'Local storage read failed');
    }
  }

  async delete(key: string): Promise<void> {
    const file = this.resolve(key);
    await rm(file, { force: true });
    await rm(`${file}.meta`, { force: true });
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.resolve(key));
      return true;
    } catch (err) {
      if (err instanceof StorageError) throw err;
      return false;
    }
  }
}
