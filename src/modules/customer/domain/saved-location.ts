import type { SavedLocationLabel } from '@/generated/prisma/client';

export interface SavedLocationDto {
  id: string;
  label: SavedLocationLabel;
  customLabel: string | null;
  contactName: string | null;
  contactMobile: string | null;
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  area: string | null;
  city: string;
  district: string | null;
  state: string;
  pinCode: string | null;
  country: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export function isValidIndianPinCode(pin: string): boolean {
  return /^[1-9][0-9]{5}$/.test(pin.trim());
}

export function isValidPostalCodeForCountry(pinCode: string, country: string): boolean {
  const trimmed = pinCode.trim();
  if (country.toUpperCase() === 'IN') {
    return isValidIndianPinCode(trimmed);
  }
  return /^[A-Za-z0-9\-\s]{3,12}$/.test(trimmed);
}

export function areCoordinatesValid(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): boolean {
  if (latitude === undefined && longitude === undefined) return true;
  if (latitude === null && longitude === null) return true;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return false;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  return latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}
