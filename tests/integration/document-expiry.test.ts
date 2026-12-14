import 'dotenv/config';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as cronGet, POST as cronPost } from '@/app/api/cron/document-expiry/route';
import { reviewKycDocument, listAdminKycQueue } from '@/modules/administration';
import { searchEligibleDrivers } from '@/modules/discovery';
import {
  getDriverVisibility,
  listDriverKycDocuments,
  submitDriverKycDocument,
} from '@/modules/driver';
import {
  resetDocumentExpiryThrottle,
  syncDriverDocumentExpiry,
} from '@/modules/driver/application/document-expiry-service';
import { endOfDayIst, istDateKey } from '@/modules/driver/domain/document-expiry';
import { registerDriver } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { MemoryPrivateFileStorage } from '@/shared/storage/providers/memory-private';
import { setPrivateFileStorageForTesting } from '@/shared/storage/provider-factory';
import { jpegUpload, pdfUpload } from '../helpers/kyc-files';
import { ValidationError } from '@/shared/errors';

const MOBILES = ['+919901040001', '+919901040002', '+919901040003'];
const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => endOfDayIst(istDateKey(new Date(Date.now() + n * DAY)))!;
const dateKeyInDays = (n: number) => istDateKey(new Date(Date.now() + n * DAY));

let seq = 0;
const storageKey = (profileId: string, type: string) =>
  `private/test/${profileId}/${type}-${Date.now()}-${seq++}`;

describe('KYC document expiry (PostgreSQL)', () => {
  let adminId: string;

  async function cleanup() {
    const admin = await prisma.user.findUnique({ where: { normalizedMobile: MOBILES[2]! } });
    if (admin) await prisma.adminAuditLog.deleteMany({ where: { adminUserId: admin.id } });
    await prisma.user.deleteMany({ where: { normalizedMobile: { in: MOBILES } } });
  }

  beforeEach(async () => {
    resetDocumentExpiryThrottle();
    setPrivateFileStorageForTesting(new MemoryPrivateFileStorage());
    await cleanup();
    const admin = await prisma.user.create({
      data: {
        fullName: 'Expiry Admin',
        normalizedMobile: MOBILES[2]!,
        passwordHash: 'hash',
        roleAssignments: { create: { role: 'ADMIN' } },
      },
    });
    adminId = admin.id;
  });
  afterEach(() => {
    resetDocumentExpiryThrottle();
  });
  afterAll(async () => {
    setPrivateFileStorageForTesting(null);
    await cleanup();
  });

  async function driver(index = 0) {
    const d = await registerDriver({
      fullName: `Expiry Driver ${index}`,
      mobileNumber: MOBILES[index]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const profile = await prisma.driverProfile.update({
      where: { userId: d.user.id },
      data: {
        experienceYears: 6,
        languagesSpoken: ['hi'],
        transmissionExpertise: ['MANUAL'],
        onboardingStatus: 'APPROVED',
        isOperationallyEligible: true,
        isPublicVisible: true,
      },
    });
    return { userId: d.user.id, profileId: profile.id };
  }

  async function doc(
    profileId: string,
    type: 'DRIVING_LICENSE' | 'IDENTITY_PROOF' | 'ADDRESS_PROOF',
    data: { status?: 'APPROVED' | 'PENDING' | 'EXPIRED'; expiresAt?: Date | null } = {}
  ) {
    return prisma.driverKycDocument.create({
      data: {
        driverProfileId: profileId,
        documentType: type,
        documentNumberMasked: 'XXXX-1234',
        storageKey: storageKey(profileId, type),
        mimeType: 'application/pdf',
        sizeBytes: 1000,
        status: data.status ?? 'APPROVED',
        expiresAt: data.expiresAt ?? null,
      },
    });
  }

  const found = async (profileId: string) =>
    (await searchEligibleDrivers({ page: 1, pageSize: 100 })).drivers.some(
      (d) => d.driverProfileId === profileId
    );

  it('expires an approved licence, hides the driver from discovery and notifies once', async () => {
    const d = await driver();
    const lic = await doc(d.profileId, 'DRIVING_LICENSE', {
      expiresAt: new Date(Date.now() - 60 * 60 * 1000),
    });
    const idp = await doc(d.profileId, 'IDENTITY_PROOF'); // no expiry: never tracked
    expect(await found(d.profileId)).toBe(true);

    const r = await syncDriverDocumentExpiry(new Date());
    expect(r.expired).toBeGreaterThanOrEqual(1);

    expect((await prisma.driverKycDocument.findUnique({ where: { id: lic.id } }))?.status).toBe(
      'EXPIRED'
    );
    expect((await prisma.driverKycDocument.findUnique({ where: { id: idp.id } }))?.status).toBe(
      'APPROVED'
    );
    const profile = await prisma.driverProfile.findUnique({ where: { id: d.profileId } });
    expect(profile).toMatchObject({ isOperationallyEligible: false, isPublicVisible: false });
    expect(await found(d.profileId)).toBe(false);

    const notes = await prisma.notification.findMany({
      where: { recipientUserId: d.userId },
      include: { deliveries: true },
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      category: 'KYC',
      eventKey: 'kyc.document_expired',
      idempotencyKey: `kyc.expired:${lic.id}`,
      actionUrl: '/driver/kyc',
    });
    expect(notes[0]!.deliveries.map((x) => x.channel).sort()).toEqual(['IN_APP', 'PUSH']);
  });

  it('is idempotent and safe to run concurrently', async () => {
    const d = await driver();
    await doc(d.profileId, 'DRIVING_LICENSE', { expiresAt: new Date(Date.now() - 1000) });
    await doc(d.profileId, 'IDENTITY_PROOF', { expiresAt: inDays(5) });

    const [a, b] = await Promise.all([
      syncDriverDocumentExpiry(new Date(), { driverProfileId: d.profileId }),
      syncDriverDocumentExpiry(new Date(), { driverProfileId: d.profileId }),
    ]);
    expect(a.expired + b.expired).toBe(1);
    const again = await syncDriverDocumentExpiry(new Date(), { driverProfileId: d.profileId });
    expect(again).toEqual({ expired: 0, driversDeactivated: 0, reminders: 0, finalReminders: 0 });

    const byKey = async (eventKey: string) =>
      prisma.notification.count({ where: { recipientUserId: d.userId, eventKey } });
    expect(await byKey('kyc.document_expired')).toBe(1);
    expect(await byKey('kyc.document_expiring')).toBe(1);
    expect(await byKey('kyc.document_expiring_final')).toBe(1);
  });

  it('sends the 30-day reminder exactly once and keeps the driver visible', async () => {
    const d = await driver();
    const lic = await doc(d.profileId, 'DRIVING_LICENSE', { expiresAt: inDays(20) });

    const first = await syncDriverDocumentExpiry(new Date(), { driverProfileId: d.profileId });
    expect(first).toMatchObject({ expired: 0, reminders: 1, finalReminders: 0 });
    expect(
      (await prisma.driverKycDocument.findUnique({ where: { id: lic.id } }))?.expiryReminderSentAt
    ).not.toBeNull();
    const second = await syncDriverDocumentExpiry(new Date(), { driverProfileId: d.profileId });
    expect(second.reminders).toBe(0);
    expect(
      await prisma.notification.count({
        where: { recipientUserId: d.userId, eventKey: 'kyc.document_expiring' },
      })
    ).toBe(1);
    expect(await found(d.profileId)).toBe(true);
  });

  it('does not remind for documents more than 30 days out, pending ones, or no-expiry ones', async () => {
    const d = await driver();
    await doc(d.profileId, 'DRIVING_LICENSE', { expiresAt: inDays(45) });
    await doc(d.profileId, 'ADDRESS_PROOF', { status: 'PENDING', expiresAt: inDays(3) });
    await doc(d.profileId, 'IDENTITY_PROOF');
    const r = await syncDriverDocumentExpiry(new Date(), { driverProfileId: d.profileId });
    expect(r).toEqual({ expired: 0, driversDeactivated: 0, reminders: 0, finalReminders: 0 });
    expect(await prisma.notification.count({ where: { recipientUserId: d.userId } })).toBe(0);
  });

  it('sends the optional 7-day reminder once, in addition to the 30-day one', async () => {
    const d = await driver();
    await doc(d.profileId, 'DRIVING_LICENSE', { expiresAt: inDays(5) });
    const scope = { driverProfileId: d.profileId };
    expect(await syncDriverDocumentExpiry(new Date(), scope)).toMatchObject({
      reminders: 1,
      finalReminders: 1,
    });
    expect(await syncDriverDocumentExpiry(new Date(), scope)).toMatchObject({
      reminders: 0,
      finalReminders: 0,
    });
  });

  it('expiring a non-core document leaves the driver visible', async () => {
    const d = await driver();
    await doc(d.profileId, 'DRIVING_LICENSE', { expiresAt: inDays(400) });
    const addr = await doc(d.profileId, 'ADDRESS_PROOF', {
      expiresAt: new Date(Date.now() - 1000),
    });
    const r = await syncDriverDocumentExpiry(new Date(), { driverProfileId: d.profileId });
    expect(r).toMatchObject({ expired: 1, driversDeactivated: 0 });
    expect((await prisma.driverKycDocument.findUnique({ where: { id: addr.id } }))?.status).toBe(
      'EXPIRED'
    );
    expect(await found(d.profileId)).toBe(true);
  });

  it('does not cancel existing bookings when a driver is deactivated', async () => {
    const d = await driver();
    await doc(d.profileId, 'DRIVING_LICENSE', { expiresAt: new Date(Date.now() - 1000) });
    const before = await prisma.booking.count({ where: { driverProfileId: d.profileId } });
    await syncDriverDocumentExpiry(new Date(), { driverProfileId: d.profileId });
    expect(await prisma.booking.count({ where: { driverProfileId: d.profileId } })).toBe(before);
  });

  it('restores visibility when a replacement is uploaded and approved by an admin', async () => {
    const d = await driver();
    const old = await doc(d.profileId, 'DRIVING_LICENSE', {
      expiresAt: new Date(Date.now() - 1000),
    });
    await doc(d.profileId, 'IDENTITY_PROOF');
    await syncDriverDocumentExpiry(new Date(), { driverProfileId: d.profileId });
    expect(await found(d.profileId)).toBe(false);

    // Replacement licence: upload (expiry captured, end of day IST) then admin approval
    const replacement = await submitDriverKycDocument(
      d.userId,
      {
        documentType: 'DRIVING_LICENSE',
        documentNumber: 'DL1420200055555',
        expiresAt: dateKeyInDays(700),
      },
      pdfUpload()
    );
    expect(replacement.status).toBe('PENDING');
    expect(replacement.expiresAt).toBe(endOfDayIst(dateKeyInDays(700))!.toISOString());
    // Still hidden while under review
    expect(await found(d.profileId)).toBe(false);

    const reviewed = await reviewKycDocument(adminId, replacement.id, { decision: 'APPROVED' });
    expect(reviewed.status).toBe('APPROVED');
    expect(reviewed.onboardingStatus).toBe('APPROVED');
    expect(await found(d.profileId)).toBe(true);

    const profile = await prisma.driverProfile.findUnique({ where: { id: d.profileId } });
    expect(profile).toMatchObject({ isOperationallyEligible: true, isPublicVisible: true });
    // The old document stays EXPIRED and is not resurrected
    expect((await prisma.driverKycDocument.findUnique({ where: { id: old.id } }))?.status).toBe(
      'EXPIRED'
    );
  });

  it('lets the admin correct the expiry during review and re-arms the reminder', async () => {
    const d = await driver();
    const sub = await submitDriverKycDocument(
      d.userId,
      {
        documentType: 'DRIVING_LICENSE',
        documentNumber: 'DL1420200066666',
        expiresAt: dateKeyInDays(10),
      },
      pdfUpload()
    );
    await prisma.driverKycDocument.update({
      where: { id: sub.id },
      data: { expiryReminderSentAt: new Date() },
    });
    const corrected = dateKeyInDays(900);
    const reviewed = await reviewKycDocument(adminId, sub.id, {
      decision: 'APPROVED',
      expiresAt: corrected,
    });
    expect(reviewed.expiresAt).toBe(endOfDayIst(corrected)!.toISOString());
    expect(reviewed.expiry).toBe('VALID');
    const row = await prisma.driverKycDocument.findUnique({ where: { id: sub.id } });
    expect(row?.expiryReminderSentAt).toBeNull();
    const audit = await prisma.adminAuditLog.findFirst({
      where: { adminUserId: adminId, targetId: sub.id },
    });
    expect(JSON.stringify(audit?.metadataJson)).toContain('expiresAtTo');
  });

  it('refuses to approve a document whose expiry has already passed', async () => {
    const d = await driver();
    const stale = await doc(d.profileId, 'DRIVING_LICENSE', {
      status: 'PENDING',
      expiresAt: new Date(Date.now() - DAY),
    });
    await expect(
      reviewKycDocument(adminId, stale.id, { decision: 'APPROVED' })
    ).rejects.toBeInstanceOf(ValidationError);
    // ...unless the admin corrects the date
    const ok = await reviewKycDocument(adminId, stale.id, {
      decision: 'APPROVED',
      expiresAt: dateKeyInDays(365),
    });
    expect(ok.status).toBe('APPROVED');
  });

  it('keeps legacy documents without an expiry working', async () => {
    const d = await driver();
    const legacy = await submitDriverKycDocument(
      d.userId,
      {
        documentType: 'IDENTITY_PROOF',
        documentNumber: '123456789012',
      },
      jpegUpload()
    );
    expect(legacy.expiresAt).toBeNull();
    expect(legacy.expiry).toBe('NONE');
    const listed = await listDriverKycDocuments(d.userId);
    expect(listed).toHaveLength(1);
    const queue = await listAdminKycQueue();
    expect(queue.find((q) => q.id === legacy.id)).toMatchObject({
      expiresAt: null,
      expiry: 'NONE',
    });
  });

  it('shows expiry on the admin queue with the expiring/expired classification', async () => {
    const d = await driver();
    const soon = await doc(d.profileId, 'DRIVING_LICENSE', { expiresAt: inDays(12) });
    const gone = await doc(d.profileId, 'IDENTITY_PROOF', {
      status: 'EXPIRED',
      expiresAt: inDays(-3),
    });
    const queue = await listAdminKycQueue();
    expect(queue.find((q) => q.id === soon.id)).toMatchObject({
      status: 'APPROVED',
      expiry: 'EXPIRING_SOON',
    });
    expect(queue.find((q) => q.id === gone.id)).toMatchObject({
      status: 'EXPIRED',
      expiry: 'EXPIRED',
    });
  });

  describe('driver visibility DTO', () => {
    it('does not count an EXPIRED licence as approved and raises an expired alert', async () => {
      const d = await driver();
      await doc(d.profileId, 'DRIVING_LICENSE', { status: 'EXPIRED', expiresAt: inDays(-2) });
      await doc(d.profileId, 'IDENTITY_PROOF');
      const v = await getDriverVisibility(d.userId);
      expect(v.checks.licenceApproved).toBe(false);
      expect(v.checks.identityApproved).toBe(true);
      expect(v.documents.licence).toBe('EXPIRED');
      expect(v.expiryAlerts).toEqual([
        expect.objectContaining({ documentType: 'DRIVING_LICENSE', state: 'EXPIRED' }),
      ]);
    });

    it('warns about an expiring licence while it still counts as approved', async () => {
      const d = await driver();
      await doc(d.profileId, 'DRIVING_LICENSE', { expiresAt: inDays(15) });
      const v = await getDriverVisibility(d.userId);
      expect(v.checks.licenceApproved).toBe(true);
      expect(v.documents.licence).toBe('APPROVED');
      expect(v.expiryAlerts).toEqual([
        expect.objectContaining({ documentType: 'DRIVING_LICENSE', state: 'EXPIRING_SOON' }),
      ]);
    });

    it('lazily expires an overdue approved document when the dashboard loads', async () => {
      const d = await driver();
      const lic = await doc(d.profileId, 'DRIVING_LICENSE', {
        expiresAt: new Date(Date.now() - 1000),
      });
      const v = await getDriverVisibility(d.userId);
      expect(v.checks.licenceApproved).toBe(false);
      expect(v.visible).toBe(false);
      expect((await prisma.driverKycDocument.findUnique({ where: { id: lic.id } }))?.status).toBe(
        'EXPIRED'
      );
    });

    it('stops alerting once a replacement is under review, and has no alerts for clean drivers', async () => {
      const d = await driver();
      await doc(d.profileId, 'DRIVING_LICENSE', { status: 'EXPIRED', expiresAt: inDays(-2) });
      await doc(d.profileId, 'DRIVING_LICENSE', { status: 'PENDING', expiresAt: inDays(300) });
      const v = await getDriverVisibility(d.userId);
      expect(v.documents.licence).toBe('PENDING');
      expect(v.expiryAlerts).toEqual([]);
    });
  });

  describe('cron route', () => {
    const saved = process.env['CRON_SECRET'];
    afterEach(() => {
      if (saved === undefined) delete process.env['CRON_SECRET'];
      else process.env['CRON_SECRET'] = saved;
    });
    const req = (method: string, auth?: string) =>
      new Request('http://localhost/api/cron/document-expiry', {
        method,
        headers: auth ? { authorization: auth } : {},
      });

    it('refuses to run when CRON_SECRET is not configured (or too short)', async () => {
      delete process.env['CRON_SECRET'];
      expect((await cronGet(req('GET', 'Bearer anything-at-all-123'))).status).toBe(503);
      expect((await cronPost(req('POST'))).status).toBe(503);
      process.env['CRON_SECRET'] = 'short';
      expect((await cronGet(req('GET', 'Bearer short'))).status).toBe(503);
    });

    it('rejects a missing or wrong secret with 401 and does not run the sync', async () => {
      process.env['CRON_SECRET'] = 'cron-secret-for-tests-0123456789';
      const d = await driver();
      const lic = await doc(d.profileId, 'DRIVING_LICENSE', {
        expiresAt: new Date(Date.now() - 1000),
      });
      for (const auth of [
        undefined,
        'Bearer nope',
        'cron-secret-for-tests-0123456789',
        'Basic abc',
      ]) {
        const res = await cronGet(req('GET', auth));
        expect(res.status).toBe(401);
      }
      expect((await prisma.driverKycDocument.findUnique({ where: { id: lic.id } }))?.status).toBe(
        'APPROVED'
      );
    });

    it('runs with the right secret (GET and POST) and returns counts', async () => {
      process.env['CRON_SECRET'] = 'cron-secret-for-tests-0123456789';
      const d = await driver();
      const lic = await doc(d.profileId, 'DRIVING_LICENSE', {
        expiresAt: new Date(Date.now() - 1000),
      });
      const res = await cronGet(req('GET', 'Bearer cron-secret-for-tests-0123456789'));
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body['ok']).toBe(true);
      expect(body['expired']).toBeGreaterThanOrEqual(1);
      for (const k of ['driversDeactivated', 'reminders', 'finalReminders']) {
        expect(typeof body[k]).toBe('number');
      }
      expect((await prisma.driverKycDocument.findUnique({ where: { id: lic.id } }))?.status).toBe(
        'EXPIRED'
      );
      const post = await cronPost(req('POST', 'Bearer cron-secret-for-tests-0123456789'));
      expect(post.status).toBe(200);
    });
  });
});
