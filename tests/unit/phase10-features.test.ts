import { describe, expect, it } from 'vitest';
import { calculateFareCommissionBreakdownPaise } from '@/modules/payment/domain/fare-calculator';
import { completeOnboardingSchema } from '@/modules/customer/validation/onboarding-schema';
import { ValidationError } from '@/shared/errors';

describe('Phase 10 calculator & onboarding unit rules', () => {
  it('computes fare and commission breakdown in integer paise without floating-point drift', () => {
    const res = calculateFareCommissionBreakdownPaise({
      hourlyBasePaise: 29900,
      durationHours: 4,
      commissionBps: 1500, // 15%
    });

    expect(res.grossFarePaise).toBe(119600);
    expect(res.platformCommissionPaise).toBe(17940);
    expect(res.estimatedDriverPayoutPaise).toBe(101660);
    expect(res.platformCommissionPaise + res.estimatedDriverPayoutPaise).toBe(res.grossFarePaise);

    expect(() =>
      calculateFareCommissionBreakdownPaise({
        hourlyBasePaise: 29900,
        durationHours: 0,
        commissionBps: 1500,
      })
    ).toThrow(ValidationError);
  });

  it('validates completeOnboardingSchema strictly', () => {
    const valid = completeOnboardingSchema.safeParse({
      fullName: 'Aarav Mehta',
      defaultCity: 'Jabalpur',
      preferredLocale: 'hi',
      emailNotifications: true,
      smsNotifications: false,
      whatsappNotifications: false,
    });
    expect(valid.success).toBe(true);

    const badLocale = completeOnboardingSchema.safeParse({
      fullName: 'Aarav Mehta',
      defaultCity: 'Jabalpur',
      preferredLocale: 'fr',
    });
    expect(badLocale.success).toBe(false);
  });
});
