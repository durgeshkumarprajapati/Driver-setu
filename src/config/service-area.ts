import { z } from 'zod';

/**
 * Launch service area. DriverSetu currently operates ONLY in Jabalpur, Madhya Pradesh.
 * To expand later: turn SERVICE_AREAS into a list (or a DB table) and replace the
 * single-city checks below with a lookup; every caller goes through this module.
 */
export const SERVICE_AREA = {
  city: 'Jabalpur',
  district: 'Jabalpur',
  state: 'Madhya Pradesh',
  country: 'IN',
  /** Jabalpur PIN codes are 482001–482021 and a few 483xxx outskirts. */
  pinPrefixes: ['482', '483'],
} as const;

export const SERVICE_AREA_LABEL = `${SERVICE_AREA.city}, ${SERVICE_AREA.state}`;

const norm = (v: string) => v.toLowerCase().replace(/[(),]/g, ' ').replace(/\s+/g, ' ').trim();

/** True for "Jabalpur", "jabalpur", "Jabalpur, Madhya Pradesh", etc. */
export function isServiceCity(value: string | null | undefined): boolean {
  if (!value) return false;
  const n = norm(value);
  return n === 'jabalpur' || n === 'jabalpur madhya pradesh' || n === 'jabalpur mp';
}

export function isServiceState(value: string | null | undefined): boolean {
  if (!value) return false;
  const n = norm(value);
  return n === 'madhya pradesh' || n === 'mp';
}

export function isServicePinCode(value: string | null | undefined): boolean {
  if (!value) return true; // PIN is optional
  return SERVICE_AREA.pinPrefixes.some((p) => value.trim().startsWith(p));
}

export const SERVICE_CITY_ERROR = `DriverSetu is currently available only in ${SERVICE_AREA_LABEL}.`;

/** Required city field, normalised to the canonical name. */
export const serviceCitySchema = z
  .string()
  .trim()
  .refine(isServiceCity, { message: SERVICE_CITY_ERROR })
  .transform(() => SERVICE_AREA.city as string);

/** Required state field, normalised to the canonical name. */
export const serviceStateSchema = z
  .string()
  .trim()
  .refine(isServiceState, { message: SERVICE_CITY_ERROR })
  .transform(() => SERVICE_AREA.state as string);

/** Approximate bounding box of Jabalpur district (used for pickup pins and live-location sanity checks). */
export const bounds = {
  minLat: 22.9,
  maxLat: 23.5,
  minLng: 79.6,
  maxLng: 80.3,
} as const;
