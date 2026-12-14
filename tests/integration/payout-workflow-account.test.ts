import 'dotenv/config';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listDriverPayoutHistory } from '@/modules/driver';
import {
  getOwnPayoutAccountRepo,
  revealPayoutAccountRepo,
  saveOwnPayoutAccountRepo,
} from '@/modules/payout-workflow/infrastructure/payout-account-repository';
import { assertPermission, type AuthSession } from '@/shared/auth';
import { prisma } from '@/shared/database/prisma';
import { AppError, ForbiddenError, NotFoundError } from '@/shared/errors';
import { decryptField } from '@/shared/security/field-encryption';
import {
  cleanupByMobiles,
  createDriver,
  createUser,
  ensureTestSecret,
} from './settlement-fixtures';

// Mobile range for this feature: +919902050001 .. +919902050030
const MOBILES = ['+919902050011', '+919902050012', '+919902050013', '+919902050014'];

const INPUT = {
  accountHolderName: 'Account Holder',
  accountNumber: '9876543210123',
  ifsc: 'SBIN0001234',
  upiId: 'holder@oksbi',
};

describe('driver payout account: encryption, masking, reveal audit (PostgreSQL)', () => {
  const savedSecret = process.env.SESSION_SECRET;
  beforeEach(async () => {
    ensureTestSecret();
    await cleanupByMobiles(MOBILES);
  });
  afterEach(() => {
    if (savedSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = savedSecret;
  });
  afterAll(async () => {
    await cleanupByMobiles(MOBILES);
  });

  it('stores the account number encrypted and returns only masked data to the driver', async () => {
    const drv = await createDriver(MOBILES[0]!, 'Acct Driver');
    const saved = await saveOwnPayoutAccountRepo(drv.userId, INPUT);

    expect(saved).toMatchObject({
      accountHolderName: 'Account Holder',
      accountLast4: '0123',
      ifsc: 'SBIN0001234',
      upiId: 'holder@oksbi',
    });
    expect(JSON.stringify(saved)).not.toContain(INPUT.accountNumber);
    expect(Object.keys(saved)).not.toContain('accountNumber');
    expect(Object.keys(saved)).not.toContain('accountNumberEncrypted');

    const row = await prisma.driverPayoutAccount.findUniqueOrThrow({
      where: { driverProfileId: drv.profileId },
    });
    expect(row.accountNumberEncrypted.startsWith('v1:')).toBe(true);
    expect(row.accountNumberEncrypted).not.toContain(INPUT.accountNumber);
    expect(decryptField(row.accountNumberEncrypted)).toBe(INPUT.accountNumber);

    const own = await getOwnPayoutAccountRepo(drv.userId);
    expect(JSON.stringify(own)).not.toContain(INPUT.accountNumber);
    const history = await listDriverPayoutHistory(drv.userId);
    expect(history.payoutAccount).toMatchObject({ accountLast4: '0123' });
    expect(JSON.stringify(history)).not.toContain(INPUT.accountNumber);
    expect(JSON.stringify(history)).not.toContain('accountNumberEncrypted');
  });

  it('notifies the driver of every change ("Payout details updated")', async () => {
    const drv = await createDriver(MOBILES[0]!, 'Acct Driver');
    await saveOwnPayoutAccountRepo(drv.userId, INPUT);
    await new Promise((r) => setTimeout(r, 5));
    await saveOwnPayoutAccountRepo(drv.userId, { ...INPUT, accountNumber: '111122223333' });
    const notes = await prisma.notification.findMany({
      where: { recipientUserId: drv.userId, eventKey: 'payout.account_updated' },
    });
    expect(notes).toHaveLength(2);
    expect(notes[0]!.titleKey).toBe('notifications.events.payoutAccountUpdatedTitle');
    // one account row per driver: the second save replaced the first
    expect(
      await prisma.driverPayoutAccount.count({ where: { driverProfileId: drv.profileId } })
    ).toBe(1);
    expect((await getOwnPayoutAccountRepo(drv.userId))!.accountLast4).toBe('3333');
  });

  it('is scoped to the signed-in driver: another driver and a customer cannot read or write it', async () => {
    const a = await createDriver(MOBILES[0]!, 'Acct Driver A');
    const b = await createDriver(MOBILES[1]!, 'Acct Driver B');
    const cust = await createUser(MOBILES[2]!, 'CUSTOMER', 'Acct Customer');
    await saveOwnPayoutAccountRepo(a.userId, INPUT);
    expect(await getOwnPayoutAccountRepo(b.userId)).toBeNull();
    await saveOwnPayoutAccountRepo(b.userId, { ...INPUT, accountNumber: '555566667777' });
    expect((await getOwnPayoutAccountRepo(a.userId))!.accountLast4).toBe('0123');
    await expect(getOwnPayoutAccountRepo(cust.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(saveOwnPayoutAccountRepo(cust.id, INPUT)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('enforces permissions: drivers manage their own account, only admins settle/reveal', () => {
    const session = (role: 'CUSTOMER' | 'DRIVER' | 'ADMIN'): AuthSession => ({
      userId: 'u1',
      roles: [role],
      role,
    });
    expect(() => assertPermission(session('DRIVER'), 'payout_account:manage_own')).not.toThrow();
    for (const role of ['CUSTOMER', 'ADMIN'] as const) {
      expect(() => assertPermission(session(role), 'payout_account:manage_own')).toThrow(
        ForbiddenError
      );
    }
    for (const role of ['CUSTOMER', 'DRIVER'] as const) {
      expect(() => assertPermission(session(role), 'settlement:manage')).toThrow(ForbiddenError);
    }
    expect(() => assertPermission(session('ADMIN'), 'settlement:manage')).not.toThrow();
  });

  it('reveal returns the decrypted number and writes one audit row per reveal, never logging the number', async () => {
    const drv = await createDriver(MOBILES[0]!, 'Acct Driver');
    const adm = await createUser(MOBILES[3]!, 'ADMIN', 'Acct Admin');
    await saveOwnPayoutAccountRepo(drv.userId, INPUT);

    const one = await revealPayoutAccountRepo(adm.id, drv.profileId);
    expect(one).toMatchObject({
      accountNumber: INPUT.accountNumber,
      accountHolderName: 'Account Holder',
      ifsc: 'SBIN0001234',
      upiId: 'holder@oksbi',
      accountLast4: '0123',
    });
    await revealPayoutAccountRepo(adm.id, drv.profileId);

    const audits = await prisma.adminAuditLog.findMany({
      where: { adminUserId: adm.id, action: 'PAYOUT_ACCOUNT_REVEALED' },
    });
    expect(audits).toHaveLength(2);
    expect(audits.every((a) => a.targetType === 'DRIVER_PAYOUT_ACCOUNT')).toBe(true);
    expect(audits.every((a) => a.targetId === drv.profileId)).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(INPUT.accountNumber);
  });

  it('reveal of a missing account is 404 and writes no audit row', async () => {
    const drv = await createDriver(MOBILES[0]!, 'Acct Driver');
    const adm = await createUser(MOBILES[3]!, 'ADMIN', 'Acct Admin');
    await expect(revealPayoutAccountRepo(adm.id, drv.profileId)).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(
      await prisma.adminAuditLog.count({
        where: { adminUserId: adm.id, action: 'PAYOUT_ACCOUNT_REVEALED' },
      })
    ).toBe(0);
  });

  it('reveal fails safely (no plaintext, no audit row) when the stored ciphertext was tampered with', async () => {
    const drv = await createDriver(MOBILES[0]!, 'Acct Driver');
    const adm = await createUser(MOBILES[3]!, 'ADMIN', 'Acct Admin');
    await saveOwnPayoutAccountRepo(drv.userId, INPUT);
    const row = await prisma.driverPayoutAccount.findUniqueOrThrow({
      where: { driverProfileId: drv.profileId },
    });
    const parts = row.accountNumberEncrypted.split(':');
    parts[3] = Buffer.from('tampered-ciphertext').toString('base64');
    await prisma.driverPayoutAccount.update({
      where: { driverProfileId: drv.profileId },
      data: { accountNumberEncrypted: parts.join(':') },
    });
    await expect(revealPayoutAccountRepo(adm.id, drv.profileId)).rejects.toBeInstanceOf(AppError);
    expect(
      await prisma.adminAuditLog.count({
        where: { adminUserId: adm.id, action: 'PAYOUT_ACCOUNT_REVEALED' },
      })
    ).toBe(0);
  });

  it('refuses to store an account when SESSION_SECRET is not configured (503) and stores nothing', async () => {
    const drv = await createDriver(MOBILES[0]!, 'Acct Driver');
    delete process.env.SESSION_SECRET;
    let err: unknown;
    try {
      await saveOwnPayoutAccountRepo(drv.userId, INPUT);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).statusCode).toBe(503);
    expect(
      await prisma.driverPayoutAccount.count({ where: { driverProfileId: drv.profileId } })
    ).toBe(0);
  });
});
