import { Prisma, type OfferCoupon } from '@/generated/prisma/client';
import {
  calculateCouponDiscountPaise,
  normalizeCouponCode,
  type CouponPreviewDto,
  type OfferCouponDto,
} from '@/modules/offers/domain/offer-rules';
import type { CreateOfferInput, UpdateOfferInput } from '@/modules/offers/validation/offer-schema';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors';

function mapOffer(row: OfferCoupon): OfferCouponDto {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    discountType: row.discountType,
    discountValue: row.discountValue,
    minBookingPaise: row.minBookingPaise,
    maxDiscountPaise: row.maxDiscountPaise,
    maxTotalUses: row.maxTotalUses,
    usedCount: row.usedCount,
    perCustomerLimit: row.perCustomerLimit,
    validFrom: row.validFrom.toISOString(),
    validUntil: row.validUntil.toISOString(),
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAdminOffersRepo(): Promise<OfferCouponDto[]> {
  const rows = await prisma.offerCoupon.findMany({
    orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
  });
  return rows.map(mapOffer);
}

export async function createOfferCouponRepo(
  adminUserId: string,
  input: CreateOfferInput
): Promise<OfferCouponDto> {
  const code = normalizeCouponCode(input.code);
  try {
    const created = await withSerializableRetry(() =>
      prisma.$transaction(
        async (tx) => {
          const row = await tx.offerCoupon.create({
            data: {
              code,
              title: input.title,
              description: input.description ?? null,
              discountType: input.discountType,
              discountValue: input.discountValue,
              minBookingPaise: input.minBookingPaise,
              maxDiscountPaise: input.maxDiscountPaise ?? null,
              maxTotalUses: input.maxTotalUses ?? null,
              perCustomerLimit: input.perCustomerLimit,
              validFrom: new Date(input.validFrom),
              validUntil: new Date(input.validUntil),
              isActive: input.isActive,
              createdByAdminId: adminUserId,
            },
          });

          await tx.adminAuditLog.create({
            data: {
              adminUserId,
              action: 'OFFER_CREATED',
              targetType: 'OfferCoupon',
              targetId: row.id,
              metadataJson: {
                code: row.code,
                discountType: row.discountType,
                discountValue: row.discountValue,
                isActive: row.isActive,
              },
            },
          });

          return row;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      )
    );
    return mapOffer(created);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError(`Coupon code ${code} already exists`);
    }
    throw err;
  }
}

export async function updateOfferCouponRepo(
  adminUserId: string,
  offerId: string,
  input: UpdateOfferInput
): Promise<OfferCouponDto> {
  const updated = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const existing = await tx.offerCoupon.findUnique({ where: { id: offerId } });
        if (!existing) {
          throw new NotFoundError('Offer coupon not found');
        }

        const row = await tx.offerCoupon.update({
          where: { id: offerId },
          data: {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.maxTotalUses !== undefined ? { maxTotalUses: input.maxTotalUses } : {}),
            ...(input.validUntil !== undefined ? { validUntil: new Date(input.validUntil) } : {}),
          },
        });

        await tx.adminAuditLog.create({
          data: {
            adminUserId,
            action:
              input.isActive !== undefined && input.isActive !== existing.isActive
                ? input.isActive
                  ? 'OFFER_ACTIVATED'
                  : 'OFFER_DEACTIVATED'
                : 'OFFER_UPDATED',
            targetType: 'OfferCoupon',
            targetId: row.id,
            metadataJson: {
              code: row.code,
              previousActive: existing.isActive,
              nextActive: row.isActive,
            },
          },
        });

        return row;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );
  return mapOffer(updated);
}

export async function validateCouponForBookingTx(
  tx: Prisma.TransactionClient,
  input: {
    code: string;
    customerUserId: string;
    baseAmountPaise: number;
    now?: Date;
  }
): Promise<{ coupon: OfferCoupon; discountPaise: number; finalAmountPaise: number }> {
  const code = normalizeCouponCode(input.code);
  const now = input.now ?? new Date();

  const coupon = await tx.offerCoupon.findUnique({ where: { code } });
  if (!coupon) {
    throw new NotFoundError('Coupon code not found');
  }
  if (!coupon.isActive) {
    throw new ConflictError('This coupon is currently inactive');
  }
  if (now < coupon.validFrom || now > coupon.validUntil) {
    throw new ConflictError('This coupon has expired or is not yet active');
  }
  if (input.baseAmountPaise < coupon.minBookingPaise) {
    throw new ValidationError(
      `Minimum booking amount of INR ${Math.ceil(coupon.minBookingPaise / 100)} is required for this coupon`
    );
  }
  if (coupon.maxTotalUses !== null && coupon.usedCount >= coupon.maxTotalUses) {
    throw new ConflictError('This coupon has reached its maximum usage limit');
  }

  const customerUses = await tx.couponRedemption.count({
    where: { couponId: coupon.id, customerUserId: input.customerUserId },
  });
  if (customerUses >= coupon.perCustomerLimit) {
    throw new ConflictError('You have already reached the usage limit for this coupon');
  }

  const discountPaise = calculateCouponDiscountPaise({
    baseAmountPaise: input.baseAmountPaise,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    maxDiscountPaise: coupon.maxDiscountPaise,
  });

  return {
    coupon,
    discountPaise,
    finalAmountPaise: input.baseAmountPaise - discountPaise,
  };
}

export async function redeemCouponInTx(
  tx: Prisma.TransactionClient,
  input: {
    code: string;
    customerUserId: string;
    paymentId: string;
    baseAmountPaise: number;
  }
): Promise<{ couponId: string; code: string; discountPaise: number; finalAmountPaise: number }> {
  const validated = await validateCouponForBookingTx(tx, input);

  // Atomic conditional increment protects against concurrent over-redemption
  if (validated.coupon.maxTotalUses !== null) {
    const res = await tx.offerCoupon.updateMany({
      where: {
        id: validated.coupon.id,
        usedCount: { lt: validated.coupon.maxTotalUses },
      },
      data: { usedCount: { increment: 1 } },
    });
    if (res.count === 0) {
      throw new ConflictError('Coupon usage limit exhausted concurrently');
    }
  } else {
    await tx.offerCoupon.update({
      where: { id: validated.coupon.id },
      data: { usedCount: { increment: 1 } },
    });
  }

  await tx.couponRedemption.create({
    data: {
      couponId: validated.coupon.id,
      customerUserId: input.customerUserId,
      paymentId: input.paymentId,
      discountPaise: validated.discountPaise,
    },
  });

  return {
    couponId: validated.coupon.id,
    code: validated.coupon.code,
    discountPaise: validated.discountPaise,
    finalAmountPaise: validated.finalAmountPaise,
  };
}

export async function previewCouponForTripRepo(
  customerUserId: string,
  code: string,
  baseAmountPaise: number
): Promise<CouponPreviewDto> {
  return prisma.$transaction(async (tx) => {
    const res = await validateCouponForBookingTx(tx, {
      code,
      customerUserId,
      baseAmountPaise,
    });
    return {
      code: res.coupon.code,
      title: res.coupon.title,
      baseAmountPaise,
      discountPaise: res.discountPaise,
      finalAmountPaise: res.finalAmountPaise,
    };
  });
}
