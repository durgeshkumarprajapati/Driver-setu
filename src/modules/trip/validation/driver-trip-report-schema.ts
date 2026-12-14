import { z } from 'zod';
import { isValidYmd, resolveIstDateRange } from '@/modules/booking/domain/booking-history';
import {
  DRIVER_TRIP_PAYMENT_FILTERS,
  DRIVER_TRIP_STATUS_FILTERS,
} from '@/modules/trip/domain/driver-trip-report';
import { validateInput } from '@/shared/validation';

const ymd = z.string().trim().refine(isValidYmd, 'Date must be a valid YYYY-MM-DD');

const baseShape = {
  from: ymd.optional(),
  to: ymd.optional(),
  status: z.enum(DRIVER_TRIP_STATUS_FILTERS).default('ALL'),
  payment: z.enum(DRIVER_TRIP_PAYMENT_FILTERS).default('ALL'),
  q: z.string().trim().max(40).optional(),
};

function checkRange(value: { from?: string; to?: string }, ctx: z.RefinementCtx) {
  try {
    resolveIstDateRange(value.from, value.to);
  } catch (err) {
    ctx.addIssue({
      code: 'custom',
      path: ['to'],
      message: err instanceof Error ? err.message : 'Invalid date range',
    });
  }
}

export const driverTripReportQuerySchema = z
  .object({
    ...baseShape,
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict()
  .superRefine(checkRange);

export const driverTripExportQuerySchema = z.object(baseShape).strict().superRefine(checkRange);

export type DriverTripReportQuery = z.infer<typeof driverTripReportQuerySchema>;
export type DriverTripExportQuery = z.infer<typeof driverTripExportQuerySchema>;

const KEYS = ['from', 'to', 'status', 'payment', 'q', 'page', 'pageSize'] as const;

/** Known keys only, empty values dropped (works for URLSearchParams and page searchParams). */
export function pickDriverTripParams(
  raw: URLSearchParams | Record<string, string | string[] | undefined>,
  keys: readonly string[] = KEYS
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const v = raw instanceof URLSearchParams ? raw.get(key) : raw[key];
    const value = Array.isArray(v) ? v[0] : v;
    if (typeof value === 'string' && value.trim() !== '') out[key] = value;
  }
  return out;
}

export function parseDriverTripReportQuery(input: unknown): DriverTripReportQuery {
  return validateInput(driverTripReportQuerySchema, input);
}

export function parseDriverTripExportQuery(input: unknown): DriverTripExportQuery {
  return validateInput(driverTripExportQuerySchema, input);
}
