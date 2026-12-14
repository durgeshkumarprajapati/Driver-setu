import { NextRequest, NextResponse } from 'next/server';
import { processPaymentWebhook } from '@/modules/payment';
import { toErrorResponse } from '@/shared/errors';
import { logger } from '@/shared/logger';

export async function POST(request: NextRequest) {
  try {
    // Exact raw body required for HMAC-SHA256 signature verification
    const rawBody = await request.text();
    const signature = request.headers.get('x-razorpay-signature');
    const eventId = request.headers.get('x-razorpay-event-id');
    const correlationId = request.headers.get('x-request-id') ?? crypto.randomUUID();

    const result = await processPaymentWebhook(rawBody, signature, eventId, correlationId);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    logger.warn('Webhook verification or processing failed', { error: err });
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}
