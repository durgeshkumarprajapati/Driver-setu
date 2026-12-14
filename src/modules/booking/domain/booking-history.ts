import type {
  BookingStatus,
  PaymentStatus,
  Prisma,
  TripEventType,
  TripStatus,
} from '@/generated/prisma/client';
import type { BookingDto } from '@/modules/booking/domain/booking-rules';
import type { RefundTrackingDto } from '@/modules/payment/domain/refund-tracking';
import { ValidationError } from '@/shared/errors';

export const BOOKING_HISTORY_PAGE_SIZE = 10;
export const MAX_DATE_RANGE_DAYS = 730;

export const BOOKING_STATUS_GROUPS = [
  'ALL',
  'UPCOMING',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'DECLINED',
] as const;
export type BookingStatusGroup = (typeof BOOKING_STATUS_GROUPS)[number];

/** Booking status refined with the trip state (Booking has no COMPLETED / IN_PROGRESS value). */
export type BookingDisplayStatus =
  'REQUESTED' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'DECLINED';

export const IN_PROGRESS_TRIP_STATUSES: readonly TripStatus[] = [
  'DRIVER_EN_ROUTE',
  'DRIVER_ARRIVED',
  'TRIP_IN_PROGRESS',
];

export interface BookingHistoryFilters {
  status: BookingStatusGroup;
  /** YYYY-MM-DD in IST, inclusive. */
  from?: string;
  /** YYYY-MM-DD in IST, inclusive. */
  to?: string;
  q?: string;
  page: number;
}

export interface BookingHistoryItem extends BookingDto {
  displayStatus: BookingDisplayStatus;
  tripId: string | null;
  tripStatus: TripStatus | null;
}

export interface BookingHistoryPage {
  items: BookingHistoryItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function deriveBookingDisplayStatus(
  status: BookingStatus,
  tripStatus: TripStatus | null
): BookingDisplayStatus {
  switch (status) {
    case 'CANCELLED':
      return 'CANCELLED';
    case 'REJECTED':
      return 'DECLINED';
    case 'REQUESTED':
      return 'REQUESTED';
    default:
      if (tripStatus === 'TRIP_COMPLETED') return 'COMPLETED';
      if (tripStatus && IN_PROGRESS_TRIP_STATUSES.includes(tripStatus)) return 'IN_PROGRESS';
      return 'ACCEPTED';
  }
}

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

export function isValidYmd(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Instant of 00:00 IST on the given calendar day. */
export function istDayStart(ymd: string): Date {
  const [y, mo, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y!, mo! - 1, d!) - IST_OFFSET_MS);
}

/**
 * Converts an inclusive IST calendar range to a half-open UTC range [gte, lt).
 * Rejects malformed dates, from > to, and spans over two years.
 */
export function resolveIstDateRange(from?: string, to?: string): { gte?: Date; lt?: Date } {
  if (from !== undefined && !isValidYmd(from)) throw new ValidationError('Invalid from date');
  if (to !== undefined && !isValidYmd(to)) throw new ValidationError('Invalid to date');
  const gte = from ? istDayStart(from) : undefined;
  const lt = to ? new Date(istDayStart(to).getTime() + DAY_MS) : undefined;
  if (gte && lt) {
    if (gte.getTime() >= lt.getTime()) {
      throw new ValidationError('The from date must not be after the to date');
    }
    if ((lt.getTime() - gte.getTime()) / DAY_MS > MAX_DATE_RANGE_DAYS) {
      throw new ValidationError('Date range cannot be longer than 2 years');
    }
  }
  return { gte, lt };
}

/** Prisma filter for one customer's booking history. Ownership is always part of the filter. */
export function buildBookingHistoryWhere(
  customerUserId: string,
  filters: Pick<BookingHistoryFilters, 'status' | 'from' | 'to' | 'q'>,
  now: Date = new Date()
): Prisma.BookingWhereInput {
  const and: Prisma.BookingWhereInput[] = [{ customerUserId }];

  switch (filters.status) {
    case 'UPCOMING':
      and.push({
        status: { in: ['REQUESTED', 'ACCEPTED'] },
        scheduledStartAt: { gt: now },
        OR: [{ trip: { is: null } }, { trip: { is: { status: 'ACCEPTED_PENDING_START' } } }],
      });
      break;
    case 'IN_PROGRESS':
      and.push({
        status: 'ACCEPTED',
        trip: { is: { status: { in: [...IN_PROGRESS_TRIP_STATUSES] } } },
      });
      break;
    case 'COMPLETED':
      and.push({ status: 'ACCEPTED', trip: { is: { status: 'TRIP_COMPLETED' } } });
      break;
    case 'CANCELLED':
      and.push({ status: 'CANCELLED' });
      break;
    case 'DECLINED':
      and.push({ status: 'REJECTED' });
      break;
    default:
      break;
  }

  const { gte, lt } = resolveIstDateRange(filters.from, filters.to);
  if (gte || lt) {
    and.push({ scheduledStartAt: { ...(gte ? { gte } : {}), ...(lt ? { lt } : {}) } });
  }

  const q = filters.q?.trim();
  if (q) {
    and.push({
      OR: [
        { bookingRef: { contains: q, mode: 'insensitive' } },
        { driverProfile: { displayName: { contains: q, mode: 'insensitive' } } },
        { driverProfile: { user: { fullName: { contains: q, mode: 'insensitive' } } } },
      ],
    });
  }
  return { AND: and };
}

export function computeTotalPages(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

// ---------------------------------------------------------------------------------------------
// Detail page DTO + timeline
// ---------------------------------------------------------------------------------------------

export type BookingTimelineCode =
  | 'BOOKING_REQUESTED'
  | 'BOOKING_ACCEPTED'
  | 'BOOKING_DECLINED'
  | 'BOOKING_CANCELLED'
  | 'PREPAYMENT_PAID'
  | 'PREPAYMENT_REFUNDED'
  | 'TRIP_CREATED'
  | 'TRIP_EN_ROUTE'
  | 'TRIP_ARRIVED'
  | 'TRIP_STARTED'
  | 'TRIP_COMPLETED';

export interface BookingTimelineEntry {
  id: string;
  at: string;
  source: 'BOOKING' | 'PAYMENT' | 'TRIP';
  code: BookingTimelineCode;
  reason: string | null;
}

const BOOKING_STATUS_TO_CODE: Record<BookingStatus, BookingTimelineCode> = {
  REQUESTED: 'BOOKING_REQUESTED',
  ACCEPTED: 'BOOKING_ACCEPTED',
  REJECTED: 'BOOKING_DECLINED',
  CANCELLED: 'BOOKING_CANCELLED',
};

/** Trip events worth showing to a customer (OTP requests / failed attempts are not). */
const TRIP_EVENT_TO_CODE: Partial<Record<TripEventType, BookingTimelineCode>> = {
  TRIP_CREATED: 'TRIP_CREATED',
  DRIVER_EN_ROUTE: 'TRIP_EN_ROUTE',
  DRIVER_ARRIVED: 'TRIP_ARRIVED',
  TRIP_STARTED: 'TRIP_STARTED',
  TRIP_COMPLETED: 'TRIP_COMPLETED',
};

const SOURCE_ORDER: Record<BookingTimelineEntry['source'], number> = {
  BOOKING: 0,
  PAYMENT: 1,
  TRIP: 2,
};

export interface TimelineInput {
  booking: {
    status: BookingStatus;
    createdAt: Date;
    respondedAt: Date | null;
    cancelledAt: Date | null;
    updatedAt: Date;
    rejectionReason: string | null;
    cancellationReason: string | null;
  };
  hasTrip: boolean;
  auditEvents: Array<{
    id: string;
    toStatus: BookingStatus;
    reason: string | null;
    createdAt: Date;
  }>;
  tripEvents: Array<{
    id: string;
    eventType: TripEventType;
    outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    createdAt: Date;
  }>;
  prepayment: { capturedAt: Date | null; refundedAt: Date | null } | null;
}

/**
 * Chronological timeline from BookingAuditEvent + TripEvent. Older bookings may have no audit rows,
 * so any booking transition that has none is reconstructed from the Booking timestamps.
 */
export function buildBookingTimeline(input: TimelineInput): BookingTimelineEntry[] {
  const entries: BookingTimelineEntry[] = [];
  const covered = new Set<BookingStatus>();

  for (const ev of input.auditEvents) {
    covered.add(ev.toStatus);
    entries.push({
      id: `audit:${ev.id}`,
      at: ev.createdAt.toISOString(),
      source: 'BOOKING',
      code: BOOKING_STATUS_TO_CODE[ev.toStatus],
      reason: ev.reason,
    });
  }

  const b = input.booking;
  const synth = (status: BookingStatus, at: Date, reason: string | null) => {
    if (covered.has(status)) return;
    entries.push({
      id: `booking:${status}`,
      at: at.toISOString(),
      source: 'BOOKING',
      code: BOOKING_STATUS_TO_CODE[status],
      reason,
    });
  };
  synth('REQUESTED', b.createdAt, null);
  if (b.status === 'ACCEPTED' || (b.status === 'CANCELLED' && input.hasTrip)) {
    synth('ACCEPTED', b.respondedAt ?? b.createdAt, null);
  }
  if (b.status === 'REJECTED') synth('REJECTED', b.respondedAt ?? b.updatedAt, b.rejectionReason);
  if (b.status === 'CANCELLED') {
    synth('CANCELLED', b.cancelledAt ?? b.updatedAt, b.cancellationReason);
  }

  for (const ev of input.tripEvents) {
    const code = TRIP_EVENT_TO_CODE[ev.eventType];
    if (!code || ev.outcome !== 'SUCCESS') continue;
    entries.push({
      id: `trip:${ev.id}`,
      at: ev.createdAt.toISOString(),
      source: 'TRIP',
      code,
      reason: null,
    });
  }

  if (input.prepayment?.capturedAt) {
    entries.push({
      id: 'prepay:paid',
      at: input.prepayment.capturedAt.toISOString(),
      source: 'PAYMENT',
      code: 'PREPAYMENT_PAID',
      reason: null,
    });
  }
  if (input.prepayment?.refundedAt) {
    entries.push({
      id: 'prepay:refunded',
      at: input.prepayment.refundedAt.toISOString(),
      source: 'PAYMENT',
      code: 'PREPAYMENT_REFUNDED',
      reason: null,
    });
  }

  return entries.sort((a, c) => {
    const diff = Date.parse(a.at) - Date.parse(c.at);
    if (diff !== 0) return diff;
    const s = SOURCE_ORDER[a.source] - SOURCE_ORDER[c.source];
    return s !== 0 ? s : a.id.localeCompare(c.id);
  });
}

export interface BookingDetailDto {
  booking: BookingHistoryItem;
  driver: {
    displayName: string;
    experienceYears: number | null;
    ratingAverage: number | null;
    reviewCount: number;
  };
  trip: {
    id: string;
    status: TripStatus;
    startedAt: string | null;
    completedAt: string | null;
  } | null;
  payment: {
    paymentRef: string;
    status: PaymentStatus;
    amountPaise: number;
    refundedPaise: number;
    method: 'CASH' | 'ONLINE';
  } | null;
  prepayment: {
    status: 'CREATED' | 'CAPTURED' | 'REFUND_PENDING' | 'REFUNDED' | 'EXPIRED';
    amountPaise: number;
    capturedAt: string | null;
    refundedAt: string | null;
  } | null;
  /** Hourly rate x duration; null when the rate could not be loaded. */
  fareEstimatePaise: number | null;
  refunds: RefundTrackingDto[];
  timeline: BookingTimelineEntry[];
  reviewRating: number | null;
  disputeCount: number;
  actions: {
    canCancel: boolean;
    canReschedule: boolean;
    canReview: boolean;
    canDispute: boolean;
  };
}
