import { deliverPushNotification } from '@/modules/notifications/infrastructure/push-delivery';
import type {
  NotificationDeliveryChannel,
  NotificationDeliveryStatus,
} from '@/generated/prisma/client';

export interface ChannelDeliveryRequest {
  notificationId: string;
  recipientUserId: string;
  channel: NotificationDeliveryChannel;
  eventKey: string;
  titleKey: string;
  bodyKey: string;
  params: Record<string, string | number | boolean>;
  actionUrl?: string | null;
}

export interface ChannelDeliveryResult {
  status: NotificationDeliveryStatus;
  providerName: string;
  providerMessageId: string | null;
  error: string | null;
}

/**
 * Dispatches a notification to the requested delivery channel.
 * External channels (EMAIL, SMS, WHATSAPP, PUSH) require real provider credentials;
 * when absent, they explicitly report UNSUPPORTED rather than faking delivery.
 */
export async function deliverToChannel(
  req: ChannelDeliveryRequest
): Promise<ChannelDeliveryResult> {
  if (req.channel === 'IN_APP') {
    return {
      status: 'DELIVERED',
      providerName: 'postgresql-in-app',
      providerMessageId: req.notificationId,
      error: null,
    };
  }

  if (req.channel === 'EMAIL') {
    const smtpUrl = process.env['SMTP_URL'];
    if (!smtpUrl) {
      return {
        status: 'UNSUPPORTED',
        providerName: 'email-unconfigured',
        providerMessageId: null,
        error: 'External email provider credentials (SMTP_URL) are not configured.',
      };
    }
    return {
      status: 'UNSUPPORTED',
      providerName: 'email-adapter-pending',
      providerMessageId: null,
      error: 'External SMTP transport requires production deployment wiring.',
    };
  }

  if (req.channel === 'SMS') {
    if (!process.env['SMS_API_KEY']) {
      return {
        status: 'UNSUPPORTED',
        providerName: 'sms-unconfigured',
        providerMessageId: null,
        error: 'External SMS gateway credentials (SMS_API_KEY) are not configured.',
      };
    }
  }

  if (req.channel === 'WHATSAPP') {
    if (!process.env['WHATSAPP_API_KEY']) {
      return {
        status: 'UNSUPPORTED',
        providerName: 'whatsapp-unconfigured',
        providerMessageId: null,
        error: 'WhatsApp Business API credentials (WHATSAPP_API_KEY) are not configured.',
      };
    }
  }

  if (req.channel === 'PUSH') {
    const outcome = await deliverPushNotification({
      recipientUserId: req.recipientUserId,
      eventKey: req.eventKey,
      titleKey: req.titleKey,
      bodyKey: req.bodyKey,
      params: req.params,
      actionUrl: req.actionUrl ?? null,
      notificationId: req.notificationId,
    });
    return {
      status: outcome.status,
      providerName: outcome.providerName,
      providerMessageId: outcome.providerMessageId,
      error: outcome.error,
    };
  }

  return {
    status: 'UNSUPPORTED',
    providerName: `${req.channel.toLowerCase()}-unconfigured`,
    providerMessageId: null,
    error: `Channel ${req.channel} adapter is not active in this environment.`,
  };
}
