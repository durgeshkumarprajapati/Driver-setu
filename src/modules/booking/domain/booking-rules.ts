import { randomInt } from 'node:crypto';
import type {
  BookingStatus,
  BookingType,
  UserRole,
  VehicleTransmission,
} from '@/generated/prisma/client';
import { ConflictError, ValidationError } from '@/shared/errors';

export interface BookingDto {
  id: string;
  bookingRef: string;
  bookingType: BookingType;
  status: BookingStatus;
  driverProfileId: string;
  driverDisplayName: string;
  customerName: string;
  pickupAddressText: string;
  pickupCity: string;
  destinationText: string | null;
  scheduledStartAt: string;
  scheduledEndAt: string;
  durationHours: number;
  customerNotes: string | null;
  vehicleMakeModel: string | null;
  vehicleRegistration: string | null;
  vehicleTransmission: VehicleTransmission | null;
  preferredPaymentMethod: 'ONLINE' | 'CASH' | null;
  /** Online prepayment of the full fare at booking: state of that payment (NONE = pay after the trip). */
  prepay: 'NONE' | 'AWAITING_PAYMENT' | 'PAID' | 'REFUNDING' | 'REFUNDED';
  rejectionReason: string | null;
  cancellationReason: string | null;
  cancelledByRole: UserRole | null;
  respondedAt: string | null;
  cancelledAt: string | null;
  isDemoData: boolean;
  createdAt: string;
  updatedAt: string;
}

const ALLOWED_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  REQUESTED: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
  ACCEPTED: ['CANCELLED'],
  REJECTED: [],
  CANCELLED: [],
};

export function assertValidBookingTransition(from: BookingStatus, to: BookingStatus): void {
  if (!ALLOWED_TRANSITIONS[from].includes(to)) {
    throw new ConflictError(`Cannot transition booking from ${from} to ${to}`);
  }
}

export function validateBookingSchedule(
  scheduledStartAt: Date,
  durationHours: number,
  now: Date = new Date()
): Date {
  if (Number.isNaN(scheduledStartAt.getTime())) {
    throw new ValidationError('Invalid scheduledStartAt timestamp');
  }
  if (scheduledStartAt.getTime() <= now.getTime()) {
    throw new ValidationError('Booking start time must be in the future');
  }
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 72) {
    throw new ValidationError('Duration must be an integer between 1 and 72 hours');
  }
  return new Date(scheduledStartAt.getTime() + durationHours * 60 * 60 * 1000);
}

export function generateBookingRef(): string {
  return `DS-${randomInt(100_000, 1_000_000)}`;
}

/**
 * Detects PostgreSQL temporal exclusion constraint violations (SQLSTATE 23P01)
 * for overlapping active driver bookings, including Prisma 7 adapter-pg wrappers.
 */
export function isBookingExclusionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;

  const record = err as {
    code?: unknown;
    originalCode?: unknown;
    message?: unknown;
    cause?: unknown;
    meta?: {
      driverAdapterError?: {
        cause?: { code?: unknown; originalCode?: unknown; message?: unknown };
      };
    };
  };

  if (record.code === 'P2004') {
    return true;
  }

  const adapterCause = record.meta?.driverAdapterError?.cause;
  if (
    adapterCause?.originalCode === '23P01' ||
    adapterCause?.code === '23P01' ||
    record.originalCode === '23P01' ||
    record.code === '23P01'
  ) {
    return true;
  }

  const msg = [
    typeof record.message === 'string' ? record.message : '',
    typeof adapterCause?.message === 'string' ? adapterCause.message : '',
  ].join('\n');

  if (msg.includes('23P01') || msg.includes('Booking_no_overlapping_active_driver_slot')) {
    return true;
  }

  return record.cause ? isBookingExclusionError(record.cause) : false;
}
