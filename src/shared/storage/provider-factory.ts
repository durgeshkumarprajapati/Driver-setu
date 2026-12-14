import { getEnv, type AppEnv } from '@/shared/env';
import { LocalPrivateFileStorage } from '@/shared/storage/providers/local-private';
import { SupabasePrivateFileStorage } from '@/shared/storage/providers/supabase-private';
import { StorageError, type PrivateFileStorage } from '@/shared/storage/private-file-storage';

type StorageEnv = Pick<
  AppEnv,
  | 'STORAGE_PROVIDER'
  | 'APP_ENVIRONMENT'
  | 'SUPABASE_URL'
  | 'SUPABASE_SERVICE_ROLE_KEY'
  | 'SUPABASE_STORAGE_BUCKET'
>;

/** Builds the provider selected by STORAGE_PROVIDER. Pure given its arguments (testable). */
export function createPrivateFileStorage(
  env: StorageEnv = getEnv(),
  vercel: string | undefined = process.env.VERCEL
): PrivateFileStorage {
  switch (env.STORAGE_PROVIDER) {
    case 'supabase-private':
      if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
        throw new StorageError(
          'NOT_CONFIGURED',
          'STORAGE_PROVIDER=supabase-private requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
        );
      }
      return new SupabasePrivateFileStorage({
        url: env.SUPABASE_URL,
        serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
        bucket: env.SUPABASE_STORAGE_BUCKET,
      });
    case 'local-private':
      return new LocalPrivateFileStorage({ appEnvironment: env.APP_ENVIRONMENT, vercel });
    case 's3-private':
    case 'gcs-private':
      throw new StorageError(
        'NOT_IMPLEMENTED',
        `STORAGE_PROVIDER=${env.STORAGE_PROVIDER} is not implemented. Use STORAGE_PROVIDER=supabase-private.`
      );
    default:
      throw new StorageError('NOT_CONFIGURED', 'Unknown STORAGE_PROVIDER');
  }
}

let override: PrivateFileStorage | null = null;
let cached: { provider: string; instance: PrivateFileStorage } | null = null;

/** The storage used by the app. Tests inject an in-memory fake with setPrivateFileStorageForTesting. */
export function getPrivateFileStorage(): PrivateFileStorage {
  if (override) return override;
  const provider = getEnv().STORAGE_PROVIDER;
  if (!cached || cached.provider !== provider) {
    cached = { provider, instance: createPrivateFileStorage() };
  }
  return cached.instance;
}

export function setPrivateFileStorageForTesting(storage: PrivateFileStorage | null): void {
  override = storage;
  cached = null;
}
