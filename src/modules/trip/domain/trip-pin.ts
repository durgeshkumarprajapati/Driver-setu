import { createHmac, timingSafeEqual } from 'node:crypto';

export const TRIP_PIN_MAX_FAILURES = 5;
export const TRIP_PIN_LOCK_WINDOW_MS = 15 * 60 * 1000;

/**
 * A customer's FIXED 4-digit trip PIN. Deterministic from (secret, customer, version), so nothing
 * reversible is stored: the PIN is recomputed on demand for the owning customer, and changing it just
 * means bumping `version`. Leading zeros are kept ("0427").
 */
export function deriveTripPin(secret: string, customerUserId: string, version: number): string {
  const digest = createHmac('sha256', secret)
    .update(`customer-trip-pin:v1:${customerUserId}:${version}`)
    .digest();
  return String(digest.readUInt32BE(0) % 10_000).padStart(4, '0');
}

export function tripPinMatches(expected: string, candidate: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(candidate, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Whether further start attempts on a trip are locked: TRIP_PIN_MAX_FAILURES failed attempts within the
 * window, counting only attempts made after the customer last changed their PIN.
 */
export function isTripPinLocked(input: {
  failureTimes: readonly Date[];
  now: Date;
  pinChangedAt: Date | null;
}): boolean {
  const since = Math.max(
    input.now.getTime() - TRIP_PIN_LOCK_WINDOW_MS,
    input.pinChangedAt ? input.pinChangedAt.getTime() : 0
  );
  return input.failureTimes.filter((t) => t.getTime() > since).length >= TRIP_PIN_MAX_FAILURES;
}
