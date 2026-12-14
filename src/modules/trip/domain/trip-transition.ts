import type { TripEventType, TripStatus } from '@/generated/prisma/client';
import { ConflictError } from '@/shared/errors';

export interface TripEventDto {
  id: string;
  eventType: TripEventType;
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  createdAt: string;
}

export interface TripDto {
  id: string;
  bookingId: string;
  bookingRef: string;
  bookingType: string;
  status: TripStatus;
  driverDisplayName: string;
  customerName: string;
  pickupAddressText: string;
  pickupCity: string;
  destinationText: string | null;
  scheduledStartAt: string;
  durationHours: number;
  enRouteAt: string | null;
  arrivedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  events: TripEventDto[];
  /**
   * The customer's fixed 4-digit trip PIN. Populated ONLY for the owning authenticated customer, only
   * while the driver has not yet started the trip, and never cached (no-store responses).
   */
  tripPin?: string | null;
  createdAt: string;
  updatedAt: string;
}

const ALLOWED_TRIP_TRANSITIONS: Record<TripStatus, readonly TripStatus[]> = {
  ACCEPTED_PENDING_START: ['DRIVER_EN_ROUTE'],
  DRIVER_EN_ROUTE: ['DRIVER_ARRIVED'],
  DRIVER_ARRIVED: ['TRIP_IN_PROGRESS'],
  TRIP_IN_PROGRESS: ['TRIP_COMPLETED'],
  TRIP_COMPLETED: [],
};

export function assertValidTripTransition(from: TripStatus, to: TripStatus): void {
  if (!ALLOWED_TRIP_TRANSITIONS[from].includes(to)) {
    throw new ConflictError(`Cannot transition trip from ${from} to ${to}`);
  }
}
