import { z } from 'zod';
import { bounds, serviceCitySchema } from '@/config/service-area';

export const createBookingSchema = z
  .object({
    driverProfileId: z.string().trim().min(1, 'Driver selection is required'),
    bookingType: z.enum(['HOURLY', 'HALF_DAY', 'FULL_DAY', 'OUTSTATION']),
    pickupLocationId: z.string().trim().min(1).optional(),
    pickupAddressText: z.string().trim().min(3).max(300).optional(),
    pickupCity: serviceCitySchema.optional(),
    /** Optional map pin; both or neither, inside the Jabalpur bounds. */
    pickupLat: z.number().min(bounds.minLat).max(bounds.maxLat).optional(),
    pickupLng: z.number().min(bounds.minLng).max(bounds.maxLng).optional(),
    destinationText: z.string().trim().max(300).nullable().optional(),
    scheduledStartAt: z
      .string()
      .datetime({ message: 'scheduledStartAt must be a valid ISO-8601 UTC timestamp' }),
    durationHours: z.coerce.number().int().min(1).max(72),
    customerNotes: z.string().trim().max(500).nullable().optional(),
    vehicleId: z.string().trim().min(1).optional(),
    preferredPaymentMethod: z.enum(['ONLINE', 'CASH']).optional(),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'Idempotency key must be at least 8 characters')
      .max(128),
  })
  .strict()
  .refine((data) => Boolean(data.pickupLocationId || (data.pickupAddressText && data.pickupCity)), {
    message: 'Either a saved pickupLocationId or pickupAddressText + pickupCity is required',
    path: ['pickupAddressText'],
  })
  .refine((data) => (data.pickupLat === undefined) === (data.pickupLng === undefined), {
    message: 'pickupLat and pickupLng must be provided together',
    path: ['pickupLat'],
  })
  .refine(
    (data) => {
      if (data.bookingType === 'OUTSTATION') {
        return Boolean(data.destinationText && data.destinationText.trim().length >= 3);
      }
      return true;
    },
    {
      message: 'Destination is required for OUTSTATION bookings',
      path: ['destinationText'],
    }
  );

export const rejectBookingSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const cancelBookingSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type RejectBookingInput = z.infer<typeof rejectBookingSchema>;
export type CancelBookingInput = z.infer<typeof cancelBookingSchema>;
