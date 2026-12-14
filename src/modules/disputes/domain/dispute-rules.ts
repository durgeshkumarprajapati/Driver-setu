import type {
  DisputeCategory,
  DisputeStatus,
  ReviewModerationStatus,
  UserRole,
} from '@/generated/prisma/client';
import { ConflictError } from '@/shared/errors';

export interface TripDisputeDto {
  id: string;
  disputeRef: string;
  tripId: string;
  bookingId: string;
  bookingRef: string;
  raisedByUserId: string;
  raisedByName: string;
  raisedByRole: UserRole;
  category: DisputeCategory;
  description: string;
  evidenceRef: string | null;
  status: DisputeStatus;
  assignedAdminId: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TripReviewDto {
  id: string;
  tripId: string;
  bookingId: string;
  bookingRef: string;
  customerUserId: string;
  customerName: string;
  driverProfileId: string;
  driverName: string;
  rating: number;
  comment: string | null;
  moderationStatus: ReviewModerationStatus;
  moderationNote: string | null;
  moderatedAt: string | null;
  createdAt: string;
}

export const ALLOWED_DISPUTE_TRANSITIONS: Record<DisputeStatus, readonly DisputeStatus[]> = {
  OPEN: ['UNDER_REVIEW', 'RESOLVED', 'DISMISSED'],
  UNDER_REVIEW: ['RESOLVED', 'DISMISSED'],
  RESOLVED: [],
  DISMISSED: [],
};

export function assertValidDisputeTransition(from: DisputeStatus, to: DisputeStatus): void {
  if (from === to) return;
  if (!ALLOWED_DISPUTE_TRANSITIONS[from].includes(to)) {
    throw new ConflictError(`Cannot transition dispute from ${from} to ${to}`);
  }
}
