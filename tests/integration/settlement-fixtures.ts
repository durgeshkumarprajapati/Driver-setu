import { prisma } from '@/shared/database/prisma';
import { encryptField } from '@/shared/security/field-encryption';

/** Integration tests that touch encrypted payout accounts need a key; use a fixed test one if the env has none. */
export function ensureTestSecret(): void {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    process.env.SESSION_SECRET = 'test-session-secret-for-payout-workflow-0123456789';
  }
}

type Role = 'CUSTOMER' | 'DRIVER' | 'ADMIN';

export async function cleanupByMobiles(mobiles: string[]): Promise<void> {
  const users = await prisma.user.findMany({
    where: { normalizedMobile: { in: mobiles } },
    select: { id: true },
  });
  const ids = users.map((u) => u.id);
  await prisma.bookingCancellationFee.deleteMany({
    where: { driverProfile: { userId: { in: ids } } },
  });
  await prisma.driverEarningLedgerEntry.deleteMany({
    where: { driverProfile: { userId: { in: ids } } },
  });
  await prisma.driverPayoutAccount.deleteMany({
    where: { driverProfile: { userId: { in: ids } } },
  });
  await prisma.driverPayout.deleteMany({ where: { driverProfile: { userId: { in: ids } } } });
  await prisma.bookingPrepayment.deleteMany({ where: { customerUserId: { in: ids } } });
  await prisma.payment.deleteMany({ where: { customerUserId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { customerUserId: { in: ids } } });
  await prisma.adminAuditLog.deleteMany({ where: { adminUserId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

export async function createUser(
  mobile: string,
  role: Role,
  fullName: string,
  createdAt?: Date
): Promise<{ id: string }> {
  return prisma.user.create({
    data: {
      fullName,
      normalizedMobile: mobile,
      passwordHash: 'hash',
      status: 'ACTIVE',
      ...(createdAt ? { createdAt } : {}),
      roleAssignments: { create: { role } },
    },
    select: { id: true },
  });
}

export async function createDriver(
  mobile: string,
  name: string,
  opts: { isDemoData?: boolean; createdAt?: Date } = {}
): Promise<{ userId: string; profileId: string }> {
  const user = await createUser(mobile, 'DRIVER', name, opts.createdAt);
  const profile = await prisma.driverProfile.create({
    data: {
      userId: user.id,
      displayName: name,
      isDemoData: opts.isDemoData ?? false,
      ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
    },
    select: { id: true },
  });
  return { userId: user.id, profileId: profile.id };
}

let seq = 0;
export function uniqueRef(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

export interface BookingFixtureInput {
  customerId: string;
  driverProfileId: string;
  at: Date;
  status?: 'REQUESTED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  demo?: boolean;
}

export async function createBooking(input: BookingFixtureInput) {
  // Active bookings of one driver may not overlap (database exclusion constraint), so fixtures that
  // reuse one driver and one timestamp get their own 3-hour slot. Report dates use createdAt.
  const slotStart = new Date(input.at.getTime() + (seq + 1) * 3 * 3_600_000);
  return prisma.booking.create({
    data: {
      bookingRef: uniqueRef('BK-T05'),
      customerUserId: input.customerId,
      driverProfileId: input.driverProfileId,
      bookingType: 'HOURLY',
      status: input.status ?? 'ACCEPTED',
      pickupAddressText: 'Napier Town',
      pickupCity: 'Jabalpur',
      scheduledStartAt: slotStart,
      scheduledEndAt: new Date(slotStart.getTime() + 7_200_000),
      durationHours: 2,
      isDemoData: input.demo ?? false,
      createdAt: input.at,
      ...(input.status === 'CANCELLED' ? { cancelledAt: input.at } : {}),
    },
  });
}

export interface CompletedTripInput extends BookingFixtureInput {
  method: 'online' | 'cash';
  amountPaise: number;
  commissionBps?: number;
  /** Default CAPTURED. */
  paymentStatus?: 'CAPTURED' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
  refundedPaise?: number;
  /** false -> no ledger row (to seed a reconciliation discrepancy). */
  ledger?: boolean;
}

export async function createCompletedTrip(input: CompletedTripInput) {
  const booking = await createBooking({ ...input, status: 'ACCEPTED' });
  const trip = await prisma.trip.create({
    data: { bookingId: booking.id, status: 'TRIP_COMPLETED', completedAt: input.at },
  });
  const payment = await prisma.payment.create({
    data: {
      paymentRef: uniqueRef('PAY-T05'),
      tripId: trip.id,
      bookingId: booking.id,
      customerUserId: input.customerId,
      amountPaise: input.amountPaise,
      refundedPaise: input.refundedPaise ?? 0,
      status: input.paymentStatus ?? 'CAPTURED',
      provider: input.method === 'cash' ? 'cash' : 'razorpay',
      pricingSnapshotJson: {},
      isDemoData: input.demo ?? false,
      capturedAt: input.at,
    },
  });
  const bps = input.commissionBps ?? 1500;
  const commission = Math.floor((input.amountPaise * bps) / 10_000);
  let entryId: string | null = null;
  if (input.ledger !== false) {
    const entry = await prisma.driverEarningLedgerEntry.create({
      data: {
        driverProfileId: input.driverProfileId,
        tripId: trip.id,
        paymentId: payment.id,
        entryType: 'EARNING',
        isDemoDerived: input.demo ?? false,
        grossAmountPaise: input.amountPaise,
        commissionBpsSnapshot: bps,
        commissionPaise: commission,
        driverNetPaise: input.amountPaise - commission,
        status: input.method === 'cash' ? 'CASH_COLLECTED' : 'PENDING_SETTLEMENT',
        createdAt: input.at,
      },
    });
    entryId = entry.id;
  }
  return {
    bookingId: booking.id,
    bookingRef: booking.bookingRef,
    tripId: trip.id,
    paymentId: payment.id,
    paymentRef: payment.paymentRef,
    entryId,
    commissionPaise: commission,
    netPaise: input.amountPaise - commission,
  };
}

/** PROCESSED refund plus (optionally) its negative ledger adjustment, as the payment flow writes them. */
export async function createRefundWithAdjustment(input: {
  paymentId: string;
  tripId: string;
  parentEntryId: string;
  driverProfileId: string;
  amountPaise: number;
  at: Date;
  bps?: number;
  adjustment?: boolean;
}) {
  const refund = await prisma.refund.create({
    data: {
      paymentId: input.paymentId,
      amountPaise: input.amountPaise,
      status: 'PROCESSED',
      idempotencyKey: uniqueRef('idem'),
      processedAt: input.at,
      createdAt: input.at,
    },
  });
  const bps = input.bps ?? 1500;
  const commissionAbs = Math.floor((input.amountPaise * bps) / 10_000);
  let adjustmentId: string | null = null;
  if (input.adjustment !== false) {
    const adj = await prisma.driverEarningLedgerEntry.create({
      data: {
        driverProfileId: input.driverProfileId,
        tripId: input.tripId,
        paymentId: input.paymentId,
        entryType: 'REFUND_ADJUSTMENT',
        refundId: refund.id,
        parentEntryId: input.parentEntryId,
        grossAmountPaise: -input.amountPaise,
        commissionBpsSnapshot: bps,
        commissionPaise: -commissionAbs,
        driverNetPaise: -(input.amountPaise - commissionAbs),
        status: 'ADJUSTED',
        isDemoDerived: false,
        createdAt: input.at,
      },
    });
    adjustmentId = adj.id;
  }
  return {
    refundId: refund.id,
    adjustmentId,
    netAbs: input.amountPaise - commissionAbs,
    commissionAbs,
  };
}

/** A payout account row (account number encrypted like the real flow). Required before a payout can be created. */
export async function createPayoutAccount(
  driverProfileId: string,
  opts: { accountNumber?: string } = {}
) {
  ensureTestSecret();
  const accountNumber = opts.accountNumber ?? '123456789012';
  return prisma.driverPayoutAccount.create({
    data: {
      driverProfileId,
      accountHolderName: 'Test Holder',
      accountNumberEncrypted: encryptField(accountNumber),
      accountLast4: accountNumber.slice(-4),
      ifsc: 'HDFC0001234',
      upiId: 'holder@okhdfc',
    },
  });
}

/**
 * A cancellation fee as the cancellation flow writes it: a CANCELLED booking, a CAPTURED prepayment
 * that retained `feePaise`, and the BookingCancellationFee row (driver net = fee - commission).
 */
export async function createCancellationFee(input: {
  customerId: string;
  driverProfileId: string;
  feePaise: number;
  at?: Date;
  bps?: number;
  status?: 'PENDING_SETTLEMENT' | 'SETTLED' | 'REVERSED';
  /** false -> no retained fee on the prepayment (to seed a reconciliation discrepancy). */
  retained?: boolean;
}) {
  const at = input.at ?? new Date();
  const booking = await createBooking({
    customerId: input.customerId,
    driverProfileId: input.driverProfileId,
    at,
    status: 'CANCELLED',
  });
  await prisma.bookingPrepayment.create({
    data: {
      bookingId: booking.id,
      customerUserId: input.customerId,
      amountPaise: input.feePaise * 5,
      status: 'REFUNDED',
      provider: 'razorpay',
      pricingSnapshotJson: {},
      capturedAt: at,
      refundedAt: at,
      retainedFeePaise: input.retained === false ? 0 : input.feePaise,
      refundAmountPaise: input.retained === false ? input.feePaise * 5 : input.feePaise * 4,
    },
  });
  const bps = input.bps ?? 1500;
  const commission = Math.floor((input.feePaise * bps) / 10_000);
  const fee = await prisma.bookingCancellationFee.create({
    data: {
      bookingId: booking.id,
      driverProfileId: input.driverProfileId,
      kind: 'LATE_CANCEL',
      feePaise: input.feePaise,
      commissionBpsSnapshot: bps,
      commissionPaise: commission,
      driverNetPaise: input.feePaise - commission,
      status: input.status ?? 'PENDING_SETTLEMENT',
      isDemoDerived: false,
      createdAt: at,
    },
  });
  return { feeId: fee.id, bookingId: booking.id, netPaise: input.feePaise - commission };
}
