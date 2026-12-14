import type {
  VehicleCategory,
  VehicleFuelType,
  VehicleTransmission,
} from '@/generated/prisma/client';
import { ValidationError } from '@/shared/errors';

export interface CustomerVehicleDto {
  id: string;
  nickname: string;
  makeModel: string;
  registrationNumber: string;
  transmission: VehicleTransmission;
  category: VehicleCategory;
  fuelType: VehicleFuelType;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export function normalizeRegistrationNumber(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{4}$/.test(cleaned)) {
    throw new ValidationError(
      'Registration number must be a valid Indian vehicle plate (e.g. MH02AB4821)'
    );
  }
  const state = cleaned.slice(0, 2);
  const rest = cleaned.slice(2);
  const match = rest.match(/^(\d{1,2})([A-Z]{1,3})(\d{4})$/);
  if (!match) return cleaned;
  return `${state} ${match[1]} ${match[2]} ${match[3]}`;
}
