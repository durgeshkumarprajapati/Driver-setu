import { z } from 'zod';
import { SUPPORTED_LOCALES } from '@/config/locales';

export const updateCustomerPreferencesSchema = z
  .object({
    preferredLocale: z.enum(SUPPORTED_LOCALES).optional(),
    preferredChannel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']).optional(),
    emailNotifications: z.boolean().optional(),
    smsNotifications: z.boolean().optional(),
    whatsappNotifications: z.boolean().optional(),
    bookingUpdatesEnabled: z.boolean().optional(),
    marketingConsent: z.boolean().optional(),
    timeDisplayFormat: z.enum(['HOUR_12', 'HOUR_24']).optional(),
  })
  .strict();

export type UpdateCustomerPreferencesInput = z.infer<typeof updateCustomerPreferencesSchema>;
