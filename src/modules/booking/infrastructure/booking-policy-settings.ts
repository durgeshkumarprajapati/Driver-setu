import { AppEnvironment, type Prisma } from '@/generated/prisma/client';
import {
  DEFAULT_BOOKING_POLICY,
  POLICY_FIELDS,
  POLICY_SETTING_KEYS,
  sanitizePolicyValue,
  type BookingPolicySettings,
} from '@/modules/booking/domain/booking-policy';
import type { UpdateBookingPolicyInput } from '@/modules/booking/validation/booking-policy-schema';
import { prisma } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';

type Client = Prisma.TransactionClient | typeof prisma;

export interface BookingPolicyDto extends BookingPolicySettings {
  updatedAt: string | null;
  defaults: BookingPolicySettings;
}

/** Cache-free read: every call hits the database so an admin change applies to the next decision. */
export async function getBookingPolicySettings(
  client: Client = prisma
): Promise<BookingPolicySettings> {
  return (await readPolicy(client)).settings;
}

async function readPolicy(client: Client) {
  const rows = await client.systemSetting.findMany({
    where: { key: { in: Object.values(POLICY_SETTING_KEYS) } },
    select: { key: true, valueJson: true, updatedAt: true },
  });
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const settings = { ...DEFAULT_BOOKING_POLICY } as BookingPolicySettings;
  let updatedAt: Date | null = null;
  for (const field of POLICY_FIELDS) {
    const row = byKey.get(POLICY_SETTING_KEYS[field]);
    if (!row) continue;
    settings[field] = sanitizePolicyValue(
      field,
      (row.valueJson as { value?: unknown } | null)?.value
    );
    if (!updatedAt || row.updatedAt > updatedAt) updatedAt = row.updatedAt;
  }
  return { settings, updatedAt };
}

export async function getBookingPolicyDto(): Promise<BookingPolicyDto> {
  const { settings, updatedAt } = await readPolicy(prisma);
  return {
    ...settings,
    updatedAt: updatedAt ? updatedAt.toISOString() : null,
    defaults: { ...DEFAULT_BOOKING_POLICY },
  };
}

/** Upserts the supplied settings and writes one AdminAuditLog row with the before/after values. */
export async function updateBookingPolicySettings(
  adminUserId: string,
  input: UpdateBookingPolicyInput
): Promise<BookingPolicyDto> {
  const production = getEnv().APP_ENVIRONMENT === 'production';
  await prisma.$transaction(async (tx) => {
    const { settings: before } = await readPolicy(tx);
    const changes: Record<string, { from: number; to: number }> = {};
    for (const field of POLICY_FIELDS) {
      const next = input[field];
      if (next === undefined) continue;
      changes[field] = { from: before[field], to: next };
      await tx.systemSetting.upsert({
        where: { key: POLICY_SETTING_KEYS[field] },
        update: { valueJson: { value: next }, isDemoData: !production },
        create: {
          key: POLICY_SETTING_KEYS[field],
          valueJson: { value: next },
          description: `Booking policy: ${field}`,
          isDemoData: !production,
          environment: production ? AppEnvironment.PRODUCTION : AppEnvironment.DEMO,
        },
      });
    }
    await tx.adminAuditLog.create({
      data: {
        adminUserId,
        action: 'BOOKING_POLICY_UPDATED',
        targetType: 'SystemSetting',
        targetId: 'booking.policy',
        metadataJson: { changes },
      },
    });
  });
  return getBookingPolicyDto();
}
