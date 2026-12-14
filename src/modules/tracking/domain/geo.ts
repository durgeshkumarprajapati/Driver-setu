import { bounds } from '@/config/service-area';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface GeoBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/** Degrees added around the Jabalpur box before a driver position ping is rejected as implausible. */
export const PING_BOUNDS_MARGIN_DEG = 0.3;

const EARTH_RADIUS_KM = 6371.0088;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in kilometres. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isValidLatitude(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
}

export function isValidLongitude(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;
}

export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  return isValidLatitude(lat) && isValidLongitude(lng);
}

export function expandBounds(box: GeoBounds, marginDeg: number): GeoBounds {
  return {
    minLat: box.minLat - marginDeg,
    maxLat: box.maxLat + marginDeg,
    minLng: box.minLng - marginDeg,
    maxLng: box.maxLng + marginDeg,
  };
}

export function isWithinBounds(lat: number, lng: number, box: GeoBounds = bounds): boolean {
  return (
    isValidCoordinate(lat, lng) &&
    lat >= box.minLat &&
    lat <= box.maxLat &&
    lng >= box.minLng &&
    lng <= box.maxLng
  );
}

/** Strict Jabalpur district box (booking pickup pins). */
export function isInJabalpur(lat: number, lng: number): boolean {
  return isWithinBounds(lat, lng, bounds);
}

/** Generous box (Jabalpur + 0.3 deg) used to reject spoofed / mis-set driver pings. */
export function isPlausibleDriverPosition(lat: number, lng: number): boolean {
  return isWithinBounds(lat, lng, expandBounds(bounds, PING_BOUNDS_MARGIN_DEG));
}
