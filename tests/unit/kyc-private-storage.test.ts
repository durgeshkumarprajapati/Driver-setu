import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildInlineContentDisposition,
  buildKycStorageKey,
  detectFileType,
  KYC_MAX_FILE_BYTES,
  sanitizeFileName,
  validateKycFile,
} from '@/shared/storage/kyc-file';
import { assertValidStorageKey, StorageError } from '@/shared/storage/private-file-storage';
import { createPrivateFileStorage } from '@/shared/storage/provider-factory';
import { LocalPrivateFileStorage } from '@/shared/storage/providers/local-private';
import { MemoryPrivateFileStorage } from '@/shared/storage/providers/memory-private';
import { SupabasePrivateFileStorage } from '@/shared/storage/providers/supabase-private';
import { tinyJpeg, tinyPdf, tinyPng } from '../helpers/kyc-files';

afterEach(() => vi.unstubAllGlobals());

describe('magic-byte file detection', () => {
  it('detects JPEG, PNG and PDF by content', () => {
    expect(detectFileType(tinyJpeg())).toEqual({ mime: 'image/jpeg', ext: 'jpg' });
    expect(detectFileType(tinyPng())).toEqual({ mime: 'image/png', ext: 'png' });
    expect(detectFileType(tinyPdf())).toEqual({ mime: 'application/pdf', ext: 'pdf' });
  });

  it('rejects HTML, executables, SVG and empty input even when named like an image', () => {
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    for (const bytes of [html, exe, svg]) {
      expect(detectFileType(bytes)).toBeNull();
      expect(() =>
        validateKycFile({ bytes, fileName: 'licence.png', clientMimeType: 'image/png' })
      ).toThrowError(
        expect.objectContaining({
          details: expect.objectContaining({ code: 'KYC_FILE_TYPE_UNSUPPORTED' }),
        })
      );
    }
    expect(() => validateKycFile({ bytes: new Uint8Array(0) })).toThrowError(
      expect.objectContaining({ details: expect.objectContaining({ code: 'KYC_FILE_EMPTY' }) })
    );
  });

  it('rejects a spoofed extension or a contradicting client MIME', () => {
    expect(() =>
      validateKycFile({ bytes: tinyPng(), fileName: 'scan.pdf', clientMimeType: 'image/png' })
    ).toThrowError(
      expect.objectContaining({
        details: expect.objectContaining({ code: 'KYC_FILE_TYPE_MISMATCH' }),
      })
    );
    expect(() =>
      validateKycFile({ bytes: tinyPdf(), fileName: 'scan.pdf', clientMimeType: 'image/jpeg' })
    ).toThrowError(
      expect.objectContaining({
        details: expect.objectContaining({ code: 'KYC_FILE_TYPE_MISMATCH' }),
      })
    );
  });

  it('accepts matching files (jpeg/jpg, missing or octet-stream client MIME) and computes SHA-256', () => {
    const ok = validateKycFile({ bytes: tinyJpeg(), fileName: 'front.JPEG', clientMimeType: '' });
    expect(ok).toMatchObject({ mime: 'image/jpeg', ext: 'jpg', sizeBytes: tinyJpeg().length });
    expect(ok.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(
      validateKycFile({
        bytes: tinyPdf(),
        fileName: 'a.pdf',
        clientMimeType: 'application/octet-stream',
      }).mime
    ).toBe('application/pdf');
  });

  it('enforces the 4 MB limit (inclusive) with a 413', () => {
    const at = new Uint8Array(KYC_MAX_FILE_BYTES);
    at.set(tinyPdf());
    expect(validateKycFile({ bytes: at }).sizeBytes).toBe(KYC_MAX_FILE_BYTES);
    const over = new Uint8Array(KYC_MAX_FILE_BYTES + 1);
    over.set(tinyPdf());
    try {
      validateKycFile({ bytes: over });
      expect.unreachable();
    } catch (err) {
      expect(err).toMatchObject({ statusCode: 413, details: { code: 'KYC_FILE_TOO_LARGE' } });
    }
  });
});

describe('storage keys and file names', () => {
  it('generates random, unguessable keys under kyc/<profile>/', () => {
    const keys = new Set(
      Array.from({ length: 50 }, () => buildKycStorageKey('cmprofile123', 'png'))
    );
    expect(keys.size).toBe(50);
    for (const k of keys) {
      expect(k).toMatch(/^kyc\/cmprofile123\/[0-9a-f-]{36}\.png$/);
      expect(() => assertValidStorageKey(k)).not.toThrow();
    }
  });

  it('refuses profile ids that could escape the prefix and unsafe object keys', () => {
    expect(() => buildKycStorageKey('../etc', 'png')).toThrow();
    for (const bad of ['', '/abs', 'a/../b', 'a//b', '../x', 'a b', 'a\\b', 'x/./y']) {
      expect(() => assertValidStorageKey(bad), bad).toThrow(StorageError);
    }
  });

  it('sanitises file names: strips paths, control and unsafe characters', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('C:\\Users\\x\\licence front.png')).toBe('licence_front.png');
    expect(sanitizeFileName('a"b\r\nc;d.pdf')).toBe('a_bc_d.pdf');
    expect(sanitizeFileName('.hidden')).toBe('hidden');
    expect(sanitizeFileName('')).toBe('document');
    expect(sanitizeFileName(null)).toBe('document');
    expect(sanitizeFileName('é.png')).toBe('png');
    expect(sanitizeFileName('x'.repeat(300)).length).toBe(80);
    expect(buildInlineContentDisposition('a"b.pdf')).toBe('inline; filename="a_b.pdf"');
  });
});

const baseEnv = {
  STORAGE_PROVIDER: 'local-private' as const,
  APP_ENVIRONMENT: 'demo' as const,
  SUPABASE_URL: undefined,
  SUPABASE_SERVICE_ROLE_KEY: undefined,
  SUPABASE_STORAGE_BUCKET: 'kyc-documents',
};

describe('provider selection', () => {
  it('selects local-private, supabase-private by STORAGE_PROVIDER', () => {
    expect(createPrivateFileStorage(baseEnv, undefined).provider).toBe('local-private');
    expect(
      createPrivateFileStorage(
        {
          ...baseEnv,
          STORAGE_PROVIDER: 'supabase-private',
          SUPABASE_URL: 'https://abc.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: 'k'.repeat(30),
        },
        undefined
      ).provider
    ).toBe('supabase-private');
  });

  it('refuses local-private in production and on Vercel with an actionable message', () => {
    expect(() =>
      createPrivateFileStorage({ ...baseEnv, APP_ENVIRONMENT: 'production' }, undefined)
    ).toThrowError(/supabase-private/);
    expect(() => createPrivateFileStorage(baseEnv, '1')).toThrowError(/Vercel/);
    try {
      createPrivateFileStorage(baseEnv, '1');
    } catch (err) {
      expect(err).toMatchObject({ storageCode: 'REFUSED' });
    }
  });

  it('requires Supabase credentials and reports s3/gcs as not implemented', () => {
    expect(() =>
      createPrivateFileStorage({ ...baseEnv, STORAGE_PROVIDER: 'supabase-private' }, undefined)
    ).toThrowError(expect.objectContaining({ storageCode: 'NOT_CONFIGURED' }));
    for (const p of ['s3-private', 'gcs-private'] as const) {
      expect(() =>
        createPrivateFileStorage({ ...baseEnv, STORAGE_PROVIDER: p }, undefined)
      ).toThrowError(/not implemented/);
    }
  });
});

describe('local-private provider', () => {
  it('stores, reads, refuses overwrite, deletes, and blocks traversal', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kyc-local-'));
    try {
      const s = new LocalPrivateFileStorage({ appEnvironment: 'demo', rootDir: dir });
      await s.put('kyc/p1/a.png', tinyPng(), 'image/png');
      expect(await s.exists('kyc/p1/a.png')).toBe(true);
      const got = await s.get('kyc/p1/a.png');
      expect(got.contentType).toBe('image/png');
      expect(Buffer.from(got.bytes).equals(Buffer.from(tinyPng()))).toBe(true);
      await expect(s.put('kyc/p1/a.png', tinyPng(), 'image/png')).rejects.toMatchObject({
        storageCode: 'ALREADY_EXISTS',
      });
      await s.delete('kyc/p1/a.png');
      expect(await s.exists('kyc/p1/a.png')).toBe(false);
      await expect(s.get('kyc/p1/a.png')).rejects.toMatchObject({ storageCode: 'NOT_FOUND' });
      await s.delete('kyc/p1/a.png'); // idempotent
      await expect(s.get('../outside')).rejects.toMatchObject({ storageCode: 'INVALID_KEY' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('in-memory provider', () => {
  it('behaves like the real contract', async () => {
    const m = new MemoryPrivateFileStorage();
    await m.put('kyc/p/x.pdf', tinyPdf(), 'application/pdf');
    await expect(m.put('kyc/p/x.pdf', tinyPdf(), 'application/pdf')).rejects.toMatchObject({
      storageCode: 'ALREADY_EXISTS',
    });
    expect((await m.get('kyc/p/x.pdf')).contentType).toBe('application/pdf');
    await m.delete('kyc/p/x.pdf');
    expect(await m.exists('kyc/p/x.pdf')).toBe(false);
  });
});

describe('supabase-private provider (mocked fetch)', () => {
  const KEY = 'service-role-secret-key-0123456789';
  const make = (retries = 0) =>
    new SupabasePrivateFileStorage({
      url: 'https://abc.supabase.co/',
      serviceRoleKey: KEY,
      bucket: 'kyc-documents',
      retries,
    });

  it('PUT: POST object URL with bearer + apikey, x-upsert false, content type and raw bytes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"Key":"x"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const bytes = tinyPng();
    await make().put('kyc/prof1/abc.png', bytes, 'image/png');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://abc.supabase.co/storage/v1/object/kyc-documents/kyc/prof1/abc.png');
    expect(url).not.toContain('/public/');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: `Bearer ${KEY}`,
      apikey: KEY,
      'x-upsert': 'false',
      'Content-Type': 'image/png',
    });
    expect(init.body).toBe(bytes);
  });

  it('GET: authenticated object URL, returns bytes and content type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(Buffer.from(tinyPdf()), {
        status: 200,
        headers: { 'content-type': 'application/pdf' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const got = await make().get('kyc/prof1/abc.pdf');
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://abc.supabase.co/storage/v1/object/kyc-documents/kyc/prof1/abc.pdf'
    );
    expect(fetchMock.mock.calls[0]![1].method).toBe('GET');
    expect(got.contentType).toBe('application/pdf');
    expect(Buffer.from(got.bytes).equals(Buffer.from(tinyPdf()))).toBe(true);
  });

  it('DELETE: bucket endpoint with a prefixes body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('[]', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await make().delete('kyc/prof1/abc.pdf');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://abc.supabase.co/storage/v1/object/kyc-documents');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body)).toEqual({ prefixes: ['kyc/prof1/abc.pdf'] });
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${KEY}`, apikey: KEY });
  });

  it('maps not found (404 and 400 not_found), duplicates, and auth errors without leaking the key', async () => {
    const s = make();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));
    await expect(s.get('kyc/p/a.png')).rejects.toMatchObject({ storageCode: 'NOT_FOUND' });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response('{"statusCode":"404","error":"not_found"}', { status: 400 })
        )
    );
    await expect(s.get('kyc/p/a.png')).rejects.toMatchObject({ storageCode: 'NOT_FOUND' });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response('{"error":"Duplicate","statusCode":"409"}', { status: 400 })
        )
    );
    await expect(s.put('kyc/p/a.png', tinyPng(), 'image/png')).rejects.toMatchObject({
      storageCode: 'ALREADY_EXISTS',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{"message":"bad jwt"}', { status: 401 }))
    );
    try {
      await s.put('kyc/p/a.png', tinyPng(), 'image/png');
      expect.unreachable();
    } catch (err) {
      expect(err).toMatchObject({ storageCode: 'UPSTREAM' });
      expect((err as Error).message).toContain('401');
      expect((err as Error).message).not.toContain(KEY);
      expect(JSON.stringify((err as StorageError).details)).not.toContain(KEY);
    }
  });

  it('exists() looks the object up in the bucket listing (never a CDN-cached GET)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('[{"name":"a.png"},{"name":"a.png.bak"}]', { status: 200 })
      )
      .mockResolvedValueOnce(new Response('[{"name":"a.png.bak"}]', { status: 200 }))
      .mockResolvedValueOnce(new Response('[]', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const s = make();
    expect(await s.exists('kyc/p/a.png')).toBe(true);
    expect(await s.exists('kyc/p/a.png')).toBe(false); // only a similarly named object exists
    expect(await s.exists('kyc/p/a.png')).toBe(false);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://abc.supabase.co/storage/v1/object/list/kyc-documents');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toMatchObject({ prefix: 'kyc/p', search: 'a.png' });
  });

  it('exists() reports a failed lookup instead of guessing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));
    await expect(make().exists('kyc/p/a.png')).rejects.toMatchObject({ storageCode: 'UPSTREAM' });
  });

  it('retries a 5xx once then succeeds, and turns network failures into UPSTREAM errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('oops', { status: 503 }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await make(1).put('kyc/p/a.png', tinyPng(), 'image/png');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNRESET')));
    await expect(make(0).get('kyc/p/a.png')).rejects.toMatchObject({ storageCode: 'UPSTREAM' });
  });

  it('refuses to build without credentials', () => {
    expect(
      () => new SupabasePrivateFileStorage({ url: '', serviceRoleKey: '', bucket: 'b' })
    ).toThrowError(expect.objectContaining({ storageCode: 'NOT_CONFIGURED' }));
  });
});
