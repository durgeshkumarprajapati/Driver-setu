import { z } from 'zod';
import { serviceCitySchema } from '@/config/service-area';
import { SUPPORTED_LOCALES } from '@/config/locales';

export const updateCustomerProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(100)
      .optional(),
    email: z.string().trim().email('Invalid email address').nullable().optional(),
    mobileNumber: z.string().trim().min(10).max(16).optional(),
    defaultCity: serviceCitySchema.nullable().optional(),
    preferredLocale: z.enum(SUPPORTED_LOCALES).optional(),
    profilePhotoKey: z
      .string()
      .trim()
      .regex(
        /^private\/profile-photo\/[a-zA-Z0-9_-]+\/[a-f0-9-]+\.(jpg|jpeg|png|webp)$/,
        'Invalid private profile photo reference'
      )
      .nullable()
      .optional(),
  })
  .strict();

export type UpdateCustomerProfileInput = z.infer<typeof updateCustomerProfileSchema>;
