import 'dotenv/config';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Only the session lookup is mocked (permissions are still enforced with the real role/permission map);
// storage is an in-memory fake, the database is real.
vi.mock('@/modules/identity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/identity')>();
  return { ...actual, requirePermission: vi.fn() };
});

import { NextRequest } from 'next/server';
import { GET as adminFileGet } from '@/app/api/admin/kyc/documents/[documentId]/file/route';
import { GET as driverFileGet } from '@/app/api/driver/kyc/documents/[documentId]/file/route';
import { GET as kycGet, POST as kycPost } from '@/app/api/driver/kyc/route';
import { listAdminKycQueue } from '@/modules/administration';
import { submitDriverKycDocument } from '@/modules/driver';
import { registerDriver, requirePermission } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { assertPermission, type UserRole } from '@/shared/auth';
import { KYC_MAX_FILE_BYTES, sha256HexOfBytes } from '@/shared/storage/kyc-file';
import { setPrivateFileStorageForTesting } from '@/shared/storage/provider-factory';
import { MemoryPrivateFileStorage } from '@/shared/storage/providers/memory-private';
import { pdfUpload, tinyPdf, tinyPng } from '../helpers/kyc-files';

const MOBILES = ['+919902030001', '+919902030002', '+919902030003', '+919902030004'];
const ORIGIN = 'http://localhost';
const requirePermissionMock = vi.mocked(requirePermission);

let actor: { userId: string; roles: UserRole[] };
const actAs = (userId: string, role: UserRole) => {
  actor = { userId, roles: [role] };
};

let storage: MemoryPrivateFileStorage;

function uploadRequest(
  fields: Record<string, string>,
  file?: { bytes: Uint8Array; name: string; type: string } | null,
  headers: Record<string, string> = { origin: ORIGIN }
) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (file)
    form.append('file', new File([Buffer.from(file.bytes)], file.name, { type: file.type }));
  return new NextRequest(`${ORIGIN}/api/driver/kyc`, { method: 'POST', body: form, headers });
}

const IDENTITY_FIELDS = { documentType: 'IDENTITY_PROOF', documentNumber: '123456789012' };
const png = { bytes: tinyPng(), name: 'id.png', type: 'image/png' };
const ctx = (documentId: string) => ({ params: Promise.resolve({ documentId }) });
const fileReq = () => new NextRequest(`${ORIGIN}/api/file`);

describe('KYC private file storage (PostgreSQL + in-memory storage)', () => {
  let driverA: { userId: string; profileId: string };
  let driverB: { userId: string; profileId: string };
  let adminId: string;

  async function cleanup() {
    const admin = await prisma.user.findUnique({ where: { normalizedMobile: MOBILES[2]! } });
    if (admin) await prisma.adminAuditLog.deleteMany({ where: { adminUserId: admin.id } });
    await prisma.user.deleteMany({ where: { normalizedMobile: { in: MOBILES } } });
  }

  async function newDriver(i: number) {
    const d = await registerDriver({
      fullName: `Kyc Files Driver ${i}`,
      mobileNumber: MOBILES[i]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const profile = await prisma.driverProfile.findUniqueOrThrow({ where: { userId: d.user.id } });
    return { userId: d.user.id, profileId: profile.id };
  }

  beforeEach(async () => {
    storage = new MemoryPrivateFileStorage();
    setPrivateFileStorageForTesting(storage);
    requirePermissionMock.mockImplementation(async (permission) => {
      assertPermission(
        { userId: actor.userId, roles: actor.roles, role: actor.roles[0]! },
        permission
      );
      return { userId: actor.userId } as never;
    });
    await cleanup();
    driverA = await newDriver(0);
    driverB = await newDriver(1);
    const admin = await prisma.user.create({
      data: {
        fullName: 'Kyc Files Admin',
        normalizedMobile: MOBILES[2]!,
        passwordHash: 'hash',
        roleAssignments: { create: { role: 'ADMIN' } },
      },
    });
    adminId = admin.id;
    actAs(driverA.userId, 'DRIVER');
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    setPrivateFileStorageForTesting(null);
    await cleanup();
  });

  async function upload(fields = IDENTITY_FIELDS) {
    const res = await kycPost(uploadRequest(fields, png));
    expect(res.status).toBe(201);
    return (await res.json()).document as { id: string; storageKey: string; hasFile: boolean };
  }

  it('stores the file privately and records provider, sha256, mime and size', async () => {
    const doc = await upload();
    expect(doc.hasFile).toBe(true);
    expect(doc.storageKey).toMatch(new RegExp(`^kyc/${driverA.profileId}/[0-9a-f-]{36}\\.png$`));
    expect(storage.objects.has(doc.storageKey)).toBe(true);

    const row = await prisma.driverKycDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(row).toMatchObject({
      storageProvider: 'memory-test',
      mimeType: 'image/png',
      sizeBytes: tinyPng().length,
      sha256: sha256HexOfBytes(tinyPng()),
      status: 'PENDING',
    });
    expect((await (await kycGet()).json()).documents[0]).toMatchObject({
      id: doc.id,
      hasFile: true,
    });
  });

  it('requires the file and rejects wrong type, spoofed content, oversize and non-multipart requests', async () => {
    const noFile = await kycPost(uploadRequest(IDENTITY_FIELDS, null));
    expect(noFile.status).toBe(400);
    expect((await noFile.json()).error.details.code).toBe('KYC_FILE_REQUIRED');

    const json = await kycPost(
      new NextRequest(`${ORIGIN}/api/driver/kyc`, {
        method: 'POST',
        body: JSON.stringify(IDENTITY_FIELDS),
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
      })
    );
    expect(json.status).toBe(415);

    const html = await kycPost(
      uploadRequest(IDENTITY_FIELDS, {
        bytes: new TextEncoder().encode('<html>x</html>'),
        name: 'id.png',
        type: 'image/png',
      })
    );
    expect(html.status).toBe(400);
    expect((await html.json()).error.details.code).toBe('KYC_FILE_TYPE_UNSUPPORTED');

    const spoofed = await kycPost(
      uploadRequest(IDENTITY_FIELDS, { bytes: tinyPng(), name: 'id.pdf', type: 'application/pdf' })
    );
    expect(spoofed.status).toBe(400);
    expect((await spoofed.json()).error.details.code).toBe('KYC_FILE_TYPE_MISMATCH');

    const big = new Uint8Array(KYC_MAX_FILE_BYTES + 1);
    big.set(tinyPdf());
    const tooBig = await kycPost(
      uploadRequest(IDENTITY_FIELDS, { bytes: big, name: 'big.pdf', type: 'application/pdf' })
    );
    expect(tooBig.status).toBe(413);
    expect((await tooBig.json()).error.details.code).toBe('KYC_FILE_TOO_LARGE');

    expect(
      await prisma.driverKycDocument.count({ where: { driverProfileId: driverA.profileId } })
    ).toBe(0);
    expect(storage.objects.size).toBe(0);
  });

  it('rejects cross-origin posts, drivers without the permission, and enforces 10 uploads per hour', async () => {
    const cross = await kycPost(
      uploadRequest(IDENTITY_FIELDS, png, { origin: 'http://evil.example' })
    );
    expect(cross.status).toBe(403);

    actAs(adminId, 'ADMIN');
    expect((await kycPost(uploadRequest(IDENTITY_FIELDS, png))).status).toBe(403);

    actAs(driverB.userId, 'DRIVER');
    for (let i = 0; i < 10; i += 1) {
      expect((await kycPost(uploadRequest(IDENTITY_FIELDS, png))).status).toBe(201);
    }
    const limited = await kycPost(uploadRequest(IDENTITY_FIELDS, png));
    expect(limited.status).toBe(429);
    expect(storage.objects.size).toBe(10);
  });

  it('keeps the previous file when a replacement is uploaded', async () => {
    const first = await upload();
    const second = await upload();
    expect(first.storageKey).not.toBe(second.storageKey);
    expect(storage.objects.has(first.storageKey)).toBe(true);
    expect(storage.objects.has(second.storageKey)).toBe(true);
  });

  it('deletes the stored file when the DB insert fails, and writes no row', async () => {
    vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('db down'));
    await expect(
      submitDriverKycDocument(driverA.userId, IDENTITY_FIELDS as never, pdfUpload())
    ).rejects.toThrow('db down');
    expect(storage.objects.size).toBe(0);
    expect(
      await prisma.driverKycDocument.count({ where: { driverProfileId: driverA.profileId } })
    ).toBe(0);
  });

  it('does not create a row when the storage upload itself fails', async () => {
    storage.failNextPut = true;
    await expect(
      submitDriverKycDocument(driverA.userId, IDENTITY_FIELDS as never, pdfUpload())
    ).rejects.toMatchObject({ storageCode: 'UPSTREAM' });
    expect(
      await prisma.driverKycDocument.count({ where: { driverProfileId: driverA.profileId } })
    ).toBe(0);
  });

  it('lets an admin view the file with safe headers and audits EVERY view', async () => {
    const doc = await upload();
    actAs(adminId, 'ADMIN');
    for (let i = 0; i < 2; i += 1) {
      const res = await adminFileGet(fileReq(), ctx(doc.id));
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png');
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('content-disposition')).toMatch(
        /^inline; filename="[A-Za-z0-9._-]+"$/
      );
      expect(res.headers.get('location')).toBeNull();
      expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(tinyPng()))).toBe(true);
    }
    const audits = await prisma.adminAuditLog.findMany({
      where: { adminUserId: adminId, action: 'KYC_DOCUMENT_VIEWED', targetId: doc.id },
    });
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({ targetType: 'DriverKycDocument' });
  });

  it('serves the DB content type, not whatever the stored object claims', async () => {
    const doc = await upload();
    const row = await prisma.driverKycDocument.findUniqueOrThrow({ where: { id: doc.id } });
    storage.objects.get(row.storageKey)!.contentType = 'text/html';
    actAs(adminId, 'ADMIN');
    const res = await adminFileGet(fileReq(), ctx(doc.id));
    expect(res.headers.get('content-type')).toBe('image/png');
  });

  it('denies admin file access without kyc:review_all and does not audit', async () => {
    const doc = await upload();
    // a driver (and a customer) cannot use the admin route
    expect((await adminFileGet(fileReq(), ctx(doc.id))).status).toBe(403);
    actAs(driverB.userId, 'CUSTOMER');
    expect((await adminFileGet(fileReq(), ctx(doc.id))).status).toBe(403);
    expect(await prisma.adminAuditLog.count({ where: { targetId: doc.id } })).toBe(0);
  });

  it('lets the owner preview their file but gives other drivers a 404', async () => {
    const doc = await upload();
    const own = await driverFileGet(fileReq(), ctx(doc.id));
    expect(own.status).toBe(200);
    expect(own.headers.get('cache-control')).toBe('private, no-store');
    expect(own.headers.get('x-content-type-options')).toBe('nosniff');

    actAs(driverB.userId, 'DRIVER');
    const other = await driverFileGet(fileReq(), ctx(doc.id));
    expect(other.status).toBe(404);
    expect((await driverFileGet(fileReq(), ctx('does-not-exist'))).status).toBe(404);

    actAs(adminId, 'ADMIN');
    expect((await driverFileGet(fileReq(), ctx(doc.id))).status).toBe(403);
  });

  it('returns 500 and audits an integrity failure when the stored bytes were tampered with', async () => {
    const doc = await upload();
    const row = await prisma.driverKycDocument.findUniqueOrThrow({ where: { id: doc.id } });
    storage.objects.get(row.storageKey)!.bytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9,
    ]);
    actAs(adminId, 'ADMIN');
    const res = await adminFileGet(fileReq(), ctx(doc.id));
    expect(res.status).toBe(500);
    expect((await res.json()).error.details.code).toBe('KYC_FILE_INTEGRITY_FAILED');
    expect(
      await prisma.adminAuditLog.count({
        where: { targetId: doc.id, action: 'KYC_DOCUMENT_VIEWED' },
      })
    ).toBe(0);
    expect(
      await prisma.adminAuditLog.count({
        where: { targetId: doc.id, action: 'KYC_DOCUMENT_INTEGRITY_FAILED' },
      })
    ).toBe(1);

    actAs(driverA.userId, 'DRIVER');
    expect((await driverFileGet(fileReq(), ctx(doc.id))).status).toBe(500);
  });

  it('returns 404 KYC_FILE_MISSING when the object is gone from storage', async () => {
    const doc = await upload();
    storage.objects.delete(doc.storageKey);
    actAs(adminId, 'ADMIN');
    const res = await adminFileGet(fileReq(), ctx(doc.id));
    expect(res.status).toBe(404);
    expect((await res.json()).error.details.code).toBe('KYC_FILE_MISSING');
  });

  it('returns a clear 404 code for legacy metadata-only rows and flags them in the admin queue', async () => {
    const legacy = await prisma.driverKycDocument.create({
      data: {
        driverProfileId: driverA.profileId,
        documentType: 'IDENTITY_PROOF',
        documentNumberMasked: 'XXXX-1234',
        storageKey: `private/legacy/${driverA.profileId}/${Date.now()}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: 1000,
      },
    });
    expect(legacy.storageProvider).toBe('none');

    const own = await driverFileGet(fileReq(), ctx(legacy.id));
    expect(own.status).toBe(404);
    expect((await own.json()).error.details.code).toBe('KYC_FILE_LEGACY_NO_FILE');

    actAs(adminId, 'ADMIN');
    const res = await adminFileGet(fileReq(), ctx(legacy.id));
    expect(res.status).toBe(404);
    expect((await res.json()).error.details.code).toBe('KYC_FILE_LEGACY_NO_FILE');
    expect(await prisma.adminAuditLog.count({ where: { targetId: legacy.id } })).toBe(0);

    const queue = await listAdminKycQueue();
    expect(queue.find((q) => q.id === legacy.id)).toMatchObject({ hasFile: false });

    const real = await (async () => {
      actAs(driverA.userId, 'DRIVER');
      return upload();
    })();
    expect((await listAdminKycQueue()).find((q) => q.id === real.id)).toMatchObject({
      hasFile: true,
    });
  });
});
