import { NextRequest, NextResponse } from 'next/server';
import { previewCouponForTrip, previewCouponSchema } from '@/modules/offers';
import { calculateTripPaymentAmountPaise } from '@/modules/payment/domain/payment-rules';
import { requirePermission } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { ForbiddenError, NotFoundError, toErrorResponse, ValidationError } from '@/shared/errors';
import { validateInput } from '@/shared/validation';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  try {
    const session = await requirePermission('payment:create');
    const body = await request.json().catch(() => null);
    const parsed = validateInput(previewCouponSchema, body);

    const [trip, rateSetting] = await Promise.all([
      prisma.trip.findUnique({
        where: { id: parsed.tripId },
        include: { booking: { select: { customerUserId: true, durationHours: true } } },
      }),
      prisma.systemSetting.findUnique({ where: { key: 'pricing.demo.city_hourly_base_paise' } }),
    ]);

    if (!trip) throw new NotFoundError('Trip not found');
    if (trip.booking.customerUserId !== session.userId) {
      throw new ForbiddenError('You can only preview coupons for your own trip');
    }

    const baseHourlyPaise = (rateSetting?.valueJson as { amountPaise?: number } | null)
      ?.amountPaise;
    if (!baseHourlyPaise || !Number.isInteger(baseHourlyPaise)) {
      throw new ValidationError('Configured hourly pricing rate is unavailable');
    }

    const baseAmountPaise = calculateTripPaymentAmountPaise({
      baseHourlyPaise,
      durationHours: trip.booking.durationHours,
    });

    const preview = await previewCouponForTrip(session.userId, parsed.code, baseAmountPaise);
    return NextResponse.json({ preview }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const mapped = toErrorResponse(err);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: NO_STORE_HEADERS });
  }
}
