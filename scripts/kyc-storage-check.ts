import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { getEnv } from '../src/shared/env';
import { createPrivateFileStorage } from '../src/shared/storage/provider-factory';

/**
 * Verifies the configured private file storage end to end: upload a tiny object, read it back, delete it.
 *   npm run check:storage
 * Prints PASS or FAIL. Never prints keys or secrets.
 */
async function main() {
  const env = getEnv();
  console.info('STORAGE_PROVIDER:', env.STORAGE_PROVIDER);
  if (env.STORAGE_PROVIDER === 'supabase-private') {
    console.info('SUPABASE_URL:', env.SUPABASE_URL ?? '(not set)');
    console.info('SUPABASE_STORAGE_BUCKET:', env.SUPABASE_STORAGE_BUCKET);
    console.info('SUPABASE_SERVICE_ROLE_KEY set:', Boolean(env.SUPABASE_SERVICE_ROLE_KEY));
  }

  const key = `healthcheck/${randomUUID()}.txt`;
  const payload = new TextEncoder().encode(`driversetu storage check ${new Date().toISOString()}`);
  let uploaded = false;
  try {
    const storage = createPrivateFileStorage(env);
    await storage.put(key, payload, 'text/plain');
    uploaded = true;
    const back = await storage.get(key);
    if (Buffer.compare(Buffer.from(back.bytes), Buffer.from(payload)) !== 0) {
      throw new Error('Read-back bytes differ from what was uploaded');
    }
    await storage.delete(key);
    uploaded = false;
    if (await storage.exists(key)) throw new Error('Object still exists after delete');
    console.info(`PASS: ${storage.provider} upload, read-back and delete all worked.`);
  } catch (err) {
    console.error('FAIL:', err instanceof Error ? err.message : String(err));
    if (uploaded) console.error('NOTE: the test object healthcheck/* may need manual deletion.');
    process.exit(1);
  }
}

void main();
