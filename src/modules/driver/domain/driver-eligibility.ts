import type { AccountStatus, DriverOnboardingStatus } from '@/generated/prisma/client';

export interface DriverEligibilityInput {
  accountStatus: AccountStatus;
  onboardingStatus: DriverOnboardingStatus;
  isOperationallyEligible: boolean;
  isPublicVisible: boolean;
}

/**
 * Pure domain rule: registered drivers are NOT automatically eligible for discovery.
 */
export function isDriverEligibleForDiscovery(input: DriverEligibilityInput): boolean {
  if (input.accountStatus !== 'ACTIVE') return false;
  if (input.onboardingStatus === 'SUSPENDED') return false;
  return input.isOperationallyEligible && input.isPublicVisible;
}
