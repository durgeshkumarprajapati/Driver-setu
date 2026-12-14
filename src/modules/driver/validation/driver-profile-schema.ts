import { z } from 'zod';
import { serviceCitySchema } from '@/config/service-area';
import { SUPPORTED_LOCALES } from '@/config/locales';

/** Transmission types customers can filter on (matches discovery). */
export const DRIVER_TRANSMISSIONS = ['MANUAL', 'AUTOMATIC'] as const;
export const MAX_SERVICE_LOCALITIES = 5;

const uniq = <T>(items: T[]) => Array.from(new Set(items));

/**
 * Driver-editable public profile details. Strict: eligibility, visibility, onboarding status,
 * display name and photo can NOT be set through this schema.
 */
export const driverProfileUpdateSchema = z
  .object({
    primaryCity: serviceCitySchema,
    experienceYears: z.number().int().min(0).max(60),
    languagesSpoken: z
      .array(z.enum(SUPPORTED_LOCALES))
      .min(1)
      .max(SUPPORTED_LOCALES.length)
      .transform(uniq),
    transmissionExpertise: z
      .array(z.enum(DRIVER_TRANSMISSIONS))
      .min(1)
      .max(DRIVER_TRANSMISSIONS.length)
      .transform(uniq),
    /** Localities inside the primary city where the driver operates (service areas). */
    serviceLocalities: z
      .array(z.string().trim().min(2).max(60))
      .max(MAX_SERVICE_LOCALITIES)
      .default([])
      .transform((list) => {
        const seen = new Set<string>();
        return list.filter((l) => {
          const key = l.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      }),
  })
  .strict();

export type DriverProfileUpdateInput = z.infer<typeof driverProfileUpdateSchema>;
