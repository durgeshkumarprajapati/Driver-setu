import { z } from 'zod';
import { NOTIFICATION_CATEGORIES } from '@/modules/notifications/domain/notification-preferences';

export const preferenceUpdateItemSchema = z
  .object({
    category: z.enum(NOTIFICATION_CATEGORIES),
    pushEnabled: z.boolean().optional(),
    emailEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.pushEnabled !== undefined || v.emailEnabled !== undefined, {
    message: 'Provide pushEnabled and/or emailEnabled',
  });

/** Partial update: only the listed categories/channels change. */
export const updateNotificationPreferencesSchema = z
  .object({
    preferences: z
      .array(preferenceUpdateItemSchema)
      .min(1)
      .max(NOTIFICATION_CATEGORIES.length)
      .refine((items) => new Set(items.map((i) => i.category)).size === items.length, {
        message: 'Each category may appear only once',
      }),
  })
  .strict();

export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesSchema
>;
