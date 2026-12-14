import { z } from 'zod';
import { SUPPORTED_LOCALES } from '@/config/locales';
import { createSavedLocationSchema } from '@/modules/customer/validation/saved-location-schema';
import { createVehicleSchema } from '@/modules/vehicle/validation/vehicle-schema';

export const completeOnboardingSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(100),
    defaultCity: z.string().trim().min(2, 'Default city is required').max(80),
    preferredLocale: z.enum(SUPPORTED_LOCALES),
    emailNotifications: z.boolean().default(true),
    smsNotifications: z.boolean().default(true),
    whatsappNotifications: z.boolean().default(false),
    vehicle: createVehicleSchema.optional(),
    location: createSavedLocationSchema.optional(),
  })
  .strict();

export type CompleteOnboardingInput = z.infer<typeof completeOnboardingSchema>;
