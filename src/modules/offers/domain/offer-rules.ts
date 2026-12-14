import type { CouponDiscountType } from '@/generated/prisma/client';
import { ValidationError } from '@/shared/errors';

export interface OfferCouponDto {
  id: string;
  code: string;
  title: string;
  description: string | null;
  discountType: CouponDiscountType;
  discountValue: number;
  minBookingPaise: number;
  maxDiscountPaise: number | null;
  maxTotalUses: number | null;
  usedCount: number;
  perCustomerLimit: number;
  validFrom: string;
  validUntil: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CouponPreviewDto {
  code: string;
  title: string;
  baseAmountPaise: number;
  discountPaise: number;
  finalAmountPaise: number;
}

export function normalizeCouponCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

/**
 * Computes discount in integer paise without floating-point drift.
 * Preserves a minimum payable amount of 100 paise (INR 1) for gateway compatibility.
 */
export function calculateCouponDiscountPaise(input: {
  baseAmountPaise: number;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountPaise: number | null;
}): number {
  if (!Number.isInteger(input.baseAmountPaise) || input.baseAmountPaise <= 0) {
    throw new ValidationError('Base amount must be a positive integer in paise');
  }
  if (!Number.isInteger(input.discountValue) || input.discountValue <= 0) {
    throw new ValidationError('Discount value must be a positive integer');
  }

  let rawDiscount =
    input.discountType === 'PERCENTAGE'
      ? Math.floor((input.baseAmountPaise * input.discountValue) / 10_000)
      : input.discountValue;

  if (input.maxDiscountPaise !== null && input.maxDiscountPaise > 0) {
    rawDiscount = Math.min(rawDiscount, input.maxDiscountPaise);
  }

  const maxAllowedDiscount = Math.max(0, input.baseAmountPaise - 100);
  return Math.max(0, Math.min(rawDiscount, maxAllowedDiscount));
}
