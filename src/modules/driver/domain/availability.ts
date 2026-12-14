import type { AvailabilityStatus } from '@/generated/prisma/client';
import { ValidationError } from '@/shared/errors';

export interface DriverAvailabilityDto {
  id: string;
  startAt: string;
  endAt: string;
  status: AvailabilityStatus;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

const MIN_WINDOW_MS = 30 * 60 * 1000; // 30 minutes
const MAX_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function validateAvailabilityWindow(startAt: Date, endAt: Date): void {
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    throw new ValidationError('Invalid availability date/time');
  }
  const diff = endAt.getTime() - startAt.getTime();
  if (diff < MIN_WINDOW_MS) {
    throw new ValidationError('Availability window must be at least 30 minutes');
  }
  if (diff > MAX_WINDOW_MS) {
    throw new ValidationError('Availability window cannot exceed 30 days');
  }
}

export function doWindowsOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}
