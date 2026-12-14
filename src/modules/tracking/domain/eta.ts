import { haversineKm, type LatLng } from './geo';

/** Straight-line distance is multiplied by this to approximate real road distance. */
export const ROAD_FACTOR = 1.3;

/** A position older than this is shown as stale. */
export const STALE_AFTER_MS = 2 * 60 * 1000;
/** Ping timestamps may be at most this far ahead of the server clock. */
export const MAX_FUTURE_SKEW_MS = 2 * 60 * 1000;
/** Ping timestamps may be at most this old. */
export const MAX_PAST_AGE_MS = 5 * 60 * 1000;
/** Minimum gap between two pings of the same driver. */
export const PING_MIN_INTERVAL_MS = 3000;

export function etaMinutes(distanceKm: number, avgSpeedKmph: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) throw new RangeError('distanceKm invalid');
  if (!Number.isFinite(avgSpeedKmph) || avgSpeedKmph <= 0) throw new RangeError('speed invalid');
  const minutes = ((distanceKm * ROAD_FACTOR) / avgSpeedKmph) * 60;
  return Math.max(1, Math.ceil(minutes - 1e-9));
}

export interface EtaEstimate {
  distanceKm: number;
  etaMinutes: number;
  etaApproximate: true;
}

export function estimateEta(driver: LatLng, pickup: LatLng, avgSpeedKmph: number): EtaEstimate {
  const distanceKm = haversineKm(driver, pickup);
  return {
    distanceKm: Math.round(distanceKm * 100) / 100,
    etaMinutes: etaMinutes(distanceKm, avgSpeedKmph),
    etaApproximate: true,
  };
}

export function isStale(updatedAt: Date | number, now: Date | number = Date.now()): boolean {
  const u = typeof updatedAt === 'number' ? updatedAt : updatedAt.getTime();
  const n = typeof now === 'number' ? now : now.getTime();
  return n - u > STALE_AFTER_MS;
}

/** True when the ping timestamp is plausible relative to the server clock. */
export function isRecordedAtAcceptable(
  recordedAt: Date | number,
  now: Date | number = Date.now()
): boolean {
  const r = typeof recordedAt === 'number' ? recordedAt : recordedAt.getTime();
  const n = typeof now === 'number' ? now : now.getTime();
  return r - n <= MAX_FUTURE_SKEW_MS && n - r <= MAX_PAST_AGE_MS;
}

export const TRACKABLE_TRIP_STATUSES = [
  'DRIVER_EN_ROUTE',
  'DRIVER_ARRIVED',
  'TRIP_IN_PROGRESS',
] as const;

export function isTrackableTripStatus(status: string): boolean {
  return (TRACKABLE_TRIP_STATUSES as readonly string[]).includes(status);
}
