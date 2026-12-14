import { z } from 'zod';

export const postLocationSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracyM: z.number().min(0).max(100_000).optional(),
    headingDeg: z.number().min(0).max(360).optional(),
    speedMps: z.number().min(0).max(100).optional(),
    /** ISO-8601 time the position was captured; defaults to server time. */
    recordedAt: z.string().datetime().optional(),
  })
  .strict();

export type PostLocationInput = z.infer<typeof postLocationSchema>;

export interface TrackingDto {
  active: boolean;
  driver?: {
    lat: number;
    lng: number;
    headingDeg: number | null;
    updatedAt: string;
    stale: boolean;
  } | null;
  pickup?: { lat: number; lng: number } | null;
  eta?: { minutes: number; distanceKm: number; etaApproximate: true } | null;
  tripStatus?: string;
}
