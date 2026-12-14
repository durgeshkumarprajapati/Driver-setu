import type { CommunicationChannel, TimeDisplayFormat } from '@/generated/prisma/client';
import type { AppLocale } from '@/config/locales';

export interface CustomerPreferencesDto {
  preferredLocale: AppLocale;
  preferredChannel: CommunicationChannel;
  emailNotifications: boolean;
  smsNotifications: boolean;
  whatsappNotifications: boolean;
  bookingUpdatesEnabled: boolean;
  marketingConsent: boolean;
  timeDisplayFormat: TimeDisplayFormat;
  updatedAt: string;
}
