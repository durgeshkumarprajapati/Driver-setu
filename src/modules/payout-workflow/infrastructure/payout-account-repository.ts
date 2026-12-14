import { dispatchNotification } from '@/modules/notifications';
import {
  maskAccountNumber,
  type MaskedPayoutAccountDto,
  type PayoutAccountInput,
} from '@/modules/payout-workflow/domain/payout-account';
import { prisma } from '@/shared/database/prisma';
import { AppError, NotFoundError } from '@/shared/errors';
import { logger } from '@/shared/logger';
import {
  decryptField,
  encryptField,
  FieldEncryptionError,
} from '@/shared/security/field-encryption';

type AccountRow = {
  accountHolderName: string;
  accountLast4: string;
  ifsc: string;
  upiId: string | null;
  updatedAt: Date;
};

/** The only shape ever sent to a driver or into a list: no full account number. */
export function toMaskedAccount(row: AccountRow): MaskedPayoutAccountDto {
  return {
    accountHolderName: row.accountHolderName,
    accountLast4: row.accountLast4,
    ifsc: row.ifsc,
    upiId: row.upiId,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const MASKED_SELECT = {
  accountHolderName: true,
  accountLast4: true,
  ifsc: true,
  upiId: true,
  updatedAt: true,
} as const;

async function profileIdForUser(userId: string): Promise<string> {
  const profile = await prisma.driverProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) throw new NotFoundError('Driver profile not found');
  return profile.id;
}

export async function getOwnPayoutAccountRepo(
  driverUserId: string
): Promise<MaskedPayoutAccountDto | null> {
  const driverProfileId = await profileIdForUser(driverUserId);
  const row = await prisma.driverPayoutAccount.findUnique({
    where: { driverProfileId },
    select: MASKED_SELECT,
  });
  return row ? toMaskedAccount(row) : null;
}

function encryptOrFail(accountNumber: string): string {
  try {
    return encryptField(accountNumber);
  } catch (err) {
    if (err instanceof FieldEncryptionError) {
      logger.error('Payout account encryption is not configured', { error: err.message });
      throw new AppError(
        'INTERNAL_ERROR',
        'Payout account storage is not configured on this server',
        503
      );
    }
    throw err;
  }
}

/**
 * Creates or replaces the signed-in driver's payout account. The account number is stored encrypted;
 * the driver is notified of every change (there is no per-user audit table, so the notification is
 * the user-visible audit trail: it lets a driver spot an account swapped by a hijacked session).
 */
export async function saveOwnPayoutAccountRepo(
  driverUserId: string,
  input: PayoutAccountInput
): Promise<MaskedPayoutAccountDto> {
  const driverProfileId = await profileIdForUser(driverUserId);
  const accountNumberEncrypted = encryptOrFail(input.accountNumber);
  const accountLast4 = input.accountNumber.slice(-4);
  const data = {
    accountHolderName: input.accountHolderName,
    accountNumberEncrypted,
    accountLast4,
    ifsc: input.ifsc,
    upiId: input.upiId ?? null,
  };
  const row = await prisma.driverPayoutAccount.upsert({
    where: { driverProfileId },
    create: { driverProfileId, ...data },
    update: data,
    select: MASKED_SELECT,
  });

  try {
    await dispatchNotification({
      recipientUserId: driverUserId,
      category: 'SECURITY',
      eventKey: 'payout.account_updated',
      idempotencyKey: `payout.account_updated:${driverProfileId}:${row.updatedAt.getTime()}`,
      titleKey: 'notifications.events.payoutAccountUpdatedTitle',
      bodyKey: 'notifications.events.payoutAccountUpdatedBody',
      params: { last4: accountLast4 },
      actionUrl: '/driver/payouts',
      requestedChannels: ['IN_APP', 'PUSH'],
    });
  } catch (err) {
    logger.error('Failed to notify driver about payout account change', {
      driverProfileId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return toMaskedAccount(row);
}

export interface RevealedPayoutAccountDto {
  driverProfileId: string;
  accountHolderName: string;
  accountNumber: string;
  accountLast4: string;
  maskedAccountNumber: string;
  ifsc: string;
  upiId: string | null;
}

/**
 * Admin-only: decrypts the full account details. Every call writes an AdminAuditLog row
 * PAYOUT_ACCOUNT_REVEALED (the number itself is never written to the log). The audit row is written
 * before anything is returned: if it cannot be recorded, nothing is revealed.
 */
export async function revealPayoutAccountRepo(
  adminUserId: string,
  driverProfileId: string,
  context: { reason?: string } = {}
): Promise<RevealedPayoutAccountDto> {
  const row = await prisma.driverPayoutAccount.findUnique({
    where: { driverProfileId },
    select: { ...MASKED_SELECT, accountNumberEncrypted: true },
  });
  if (!row) throw new NotFoundError('This driver has not added payout account details');

  let accountNumber: string;
  try {
    accountNumber = decryptField(row.accountNumberEncrypted);
  } catch (err) {
    if (err instanceof FieldEncryptionError) {
      logger.error('Payout account could not be decrypted', { driverProfileId });
      throw new AppError(
        'INTERNAL_ERROR',
        'Payout account details cannot be decrypted; ask the driver to enter them again',
        500
      );
    }
    throw err;
  }

  await prisma.adminAuditLog.create({
    data: {
      adminUserId,
      action: 'PAYOUT_ACCOUNT_REVEALED',
      targetType: 'DRIVER_PAYOUT_ACCOUNT',
      targetId: driverProfileId,
      metadataJson: { accountLast4: row.accountLast4, ...(context.reason ? context : {}) },
    },
  });

  return {
    driverProfileId,
    accountHolderName: row.accountHolderName,
    accountNumber,
    accountLast4: row.accountLast4,
    maskedAccountNumber: maskAccountNumber(row.accountLast4),
    ifsc: row.ifsc,
    upiId: row.upiId,
  };
}
