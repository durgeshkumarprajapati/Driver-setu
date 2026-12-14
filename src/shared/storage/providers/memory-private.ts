import {
  assertValidStorageKey,
  StorageError,
  type PrivateFileStorage,
} from '@/shared/storage/private-file-storage';

/** In-memory provider for unit/integration tests. No network, no disk. */
export class MemoryPrivateFileStorage implements PrivateFileStorage {
  readonly provider = 'memory-test';
  readonly objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  /** Set to make the next put() fail (to test cleanup paths). */
  failNextPut = false;

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    assertValidStorageKey(key);
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new StorageError('UPSTREAM', 'Storage upload failed (simulated)');
    }
    if (this.objects.has(key)) throw new StorageError('ALREADY_EXISTS', 'Object already exists');
    this.objects.set(key, { bytes: new Uint8Array(bytes), contentType });
  }

  async get(key: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    assertValidStorageKey(key);
    const found = this.objects.get(key);
    if (!found) throw new StorageError('NOT_FOUND', 'Stored file not found');
    return { bytes: new Uint8Array(found.bytes), contentType: found.contentType };
  }

  async delete(key: string): Promise<void> {
    assertValidStorageKey(key);
    this.objects.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    assertValidStorageKey(key);
    return this.objects.has(key);
  }
}
