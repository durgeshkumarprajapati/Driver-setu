import { z } from 'zod';
import {
  BOOKING_STATUS_GROUPS,
  isValidYmd,
  resolveIstDateRange,
} from '@/modules/booking/domain/booking-history';
import { validateInput } from '@/shared/validation';

const ymd = z.string().trim().refine(isValidYmd, 'Date must be a valid YYYY-MM-DD');

export const bookingHistoryQuerySchema = z
  .object({
    status: z.enum(BOOKING_STATUS_GROUPS).default('ALL'),
    from: ymd.optional(),
    to: ymd.optional(),
    q: z.string().trim().max(60).optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    try {
      resolveIstDateRange(value.from, value.to);
    } catch (err) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: err instanceof Error ? err.message : 'Invalid date range',
      });
    }
  });

export type BookingHistoryQuery = z.infer<typeof bookingHistoryQuerySchema>;

const KNOWN_KEYS = ['status', 'from', 'to', 'q', 'page'] as const;

/** Picks the known filter keys from URLSearchParams / page searchParams and drops empty values. */
export function pickBookingHistoryParams(
  raw: URLSearchParams | Record<string, string | string[] | undefined>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of KNOWN_KEYS) {
    const v = raw instanceof URLSearchParams ? raw.get(key) : raw[key];
    const value = Array.isArray(v) ? v[0] : v;
    if (typeof value === 'string' && value.trim() !== '') out[key] = value;
  }
  return out;
}

export function parseBookingHistoryQuery(input: unknown): BookingHistoryQuery {
  return validateInput(bookingHistoryQuerySchema, input);
}
