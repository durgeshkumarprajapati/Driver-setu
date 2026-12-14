import type { Prisma } from '@/generated/prisma/client';
import {
  IN_PROGRESS_TRIP_STATUSES,
  resolveIstDateRange,
} from '@/modules/booking/domain/booking-history';

export const DRIVER_TRIP_REPORT_PAGE_SIZE = 10;
export const DRIVER_TRIP_EXPORT_ROW_LIMIT = 5000;

export const DRIVER_TRIP_STATUS_FILTERS = ['ALL', 'COMPLETED', 'CANCELLED', 'IN_PROGRESS'] as const;
export type DriverTripStatusFilter = (typeof DRIVER_TRIP_STATUS_FILTERS)[number];

export const DRIVER_TRIP_PAYMENT_FILTERS = ['ALL', 'ONLINE', 'CASH'] as const;
export type DriverTripPaymentFilter = (typeof DRIVER_TRIP_PAYMENT_FILTERS)[number];

export interface DriverTripReportFilters {
  from?: string;
  to?: string;
  status: DriverTripStatusFilter;
  payment: DriverTripPaymentFilter;
  q?: string;
}

export type DriverTripRowStatus = 'COMPLETED' | 'CANCELLED' | 'IN_PROGRESS' | 'UPCOMING';

export interface DriverTripReportRow {
  bookingId: string;
  tripId: string | null;
  bookingRef: string;
  scheduledStartAt: string;
  status: DriverTripRowStatus;
  durationHours: number;
  pickupCity: string;
  paymentMethod: 'ONLINE' | 'CASH' | null;
  grossPaise: number;
  commissionPaise: number;
  netPaise: number;
  earningStatus: string | null;
}

export interface DriverTripReportSummary {
  trips: number;
  completedTrips: number;
  totalHours: number;
  grossPaise: number;
  commissionPaise: number;
  netPaise: number;
}

export interface DriverTripReportPage {
  rows: DriverTripReportRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: DriverTripReportSummary;
}

export function deriveDriverTripRowStatus(
  bookingStatus: string,
  tripStatus: string | null
): DriverTripRowStatus {
  if (bookingStatus === 'CANCELLED') return 'CANCELLED';
  if (tripStatus === 'TRIP_COMPLETED') return 'COMPLETED';
  if (tripStatus && (IN_PROGRESS_TRIP_STATUSES as readonly string[]).includes(tripStatus)) {
    return 'IN_PROGRESS';
  }
  return 'UPCOMING';
}

/**
 * Prisma filter for the driver's trip history. The history covers accepted and cancelled bookings
 * (declined requests never became trips). Prepaid bookings stay hidden from the driver until paid,
 * exactly like the driver's booking list.
 */
export function buildDriverTripReportWhere(
  driverUserId: string,
  filters: DriverTripReportFilters
): Prisma.BookingWhereInput {
  const and: Prisma.BookingWhereInput[] = [
    { driverProfile: { userId: driverUserId } },
    { status: { in: ['ACCEPTED', 'CANCELLED'] } },
    {
      OR: [
        { prepayRequired: false },
        { prepayment: { status: { in: ['CAPTURED', 'REFUND_PENDING', 'REFUNDED'] } } },
      ],
    },
  ];

  switch (filters.status) {
    case 'COMPLETED':
      and.push({ status: 'ACCEPTED', trip: { is: { status: 'TRIP_COMPLETED' } } });
      break;
    case 'CANCELLED':
      and.push({ status: 'CANCELLED' });
      break;
    case 'IN_PROGRESS':
      and.push({
        status: 'ACCEPTED',
        trip: { is: { status: { in: [...IN_PROGRESS_TRIP_STATUSES] } } },
      });
      break;
    default:
      break;
  }

  const { gte, lt } = resolveIstDateRange(filters.from, filters.to);
  if (gte || lt) {
    and.push({ scheduledStartAt: { ...(gte ? { gte } : {}), ...(lt ? { lt } : {}) } });
  }

  const q = filters.q?.trim();
  if (q) and.push({ bookingRef: { contains: q, mode: 'insensitive' } });

  // Payment method: the actual payment when one exists, otherwise the customer's stated preference
  if (filters.payment === 'CASH') {
    and.push({
      OR: [
        { payment: { is: { provider: 'cash' } } },
        { payment: { is: null }, preferredPaymentMethod: 'CASH' },
      ],
    });
  } else if (filters.payment === 'ONLINE') {
    and.push({
      OR: [
        { payment: { is: { provider: { not: 'cash' } } } },
        { payment: { is: null }, preferredPaymentMethod: 'ONLINE' },
      ],
    });
  }

  return { AND: and };
}

// ---------------------------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------------------------

export const CSV_BOM = '﻿';

export const DRIVER_TRIP_CSV_HEADERS = [
  'date_ist',
  'booking_ref',
  'status',
  'duration_hours',
  'pickup_city',
  'payment_method',
  'gross_inr',
  'commission_inr',
  'driver_net_inr',
  'earning_status',
] as const;

const IST_OFFSET_MS = 330 * 60_000;

/** `YYYY-MM-DD HH:mm` in IST for an ISO timestamp. */
export function formatIstDateTime(iso: string): string {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Integer paise -> plain rupee string with two decimals ("1234.50"); no symbol so Excel reads it as a number. */
export function formatPaiseAsInrNumber(paise: number): string {
  if (!Number.isInteger(paise)) throw new RangeError('Monetary amounts must be integer paise');
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Neutralises spreadsheet formula injection in text cells and quotes per RFC 4180. */
export function escapeCsvText(value: string): string {
  let v = value;
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  if (/[",\r\n]/.test(v)) v = `"${v.replace(/"/g, '""')}"`;
  return v;
}

export type CsvCell = string | { number: string };

function cell(c: CsvCell): string {
  // Numbers come from our own formatter (they may legitimately start with "-"), never from user text
  return typeof c === 'string' ? escapeCsvText(c) : c.number;
}

export function buildCsv(headers: readonly string[], rows: CsvCell[][]): string {
  const lines = [headers.map((h) => escapeCsvText(h)).join(',')];
  for (const r of rows) lines.push(r.map(cell).join(','));
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`;
}

export function buildDriverTripCsv(rows: DriverTripReportRow[]): string {
  return buildCsv(
    DRIVER_TRIP_CSV_HEADERS,
    rows.map((r) => [
      formatIstDateTime(r.scheduledStartAt),
      r.bookingRef,
      r.status,
      { number: String(r.durationHours) },
      r.pickupCity,
      r.paymentMethod ?? '',
      { number: formatPaiseAsInrNumber(r.grossPaise) },
      { number: formatPaiseAsInrNumber(r.commissionPaise) },
      { number: formatPaiseAsInrNumber(r.netPaise) },
      r.earningStatus ?? '',
    ])
  );
}

/** `driversetu-trips_<from|all>_<to|all>.csv` (only validated YYYY-MM-DD values reach here). */
export function buildDriverTripCsvFilename(from?: string, to?: string): string {
  return `driversetu-trips_${from ?? 'start'}_${to ?? 'today'}.csv`;
}
