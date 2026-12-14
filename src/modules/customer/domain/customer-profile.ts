import type { AccountStatus } from '@/generated/prisma/client';

export interface ProfileCompletionResult {
  percentage: number;
  completedFields: string[];
  missingFields: string[];
  isBasicComplete: boolean;
}

export interface CustomerProfileDto {
  userId: string;
  customerProfileId: string;
  fullName: string;
  email: string | null;
  emailVerified: boolean;
  mobileNumber: string | null;
  mobileVerified: boolean;
  preferredLocale: string;
  defaultCity: string | null;
  profilePhotoKey: string | null;
  accountStatus: AccountStatus;
  completion: ProfileCompletionResult;
  createdAt: string;
  updatedAt: string;
}

export function calculateProfileCompletion(input: {
  fullName: string;
  mobileVerified: boolean;
  email: string | null;
  emailVerified: boolean;
  defaultCity: string | null;
  savedLocationsCount: number;
}): ProfileCompletionResult {
  const checks: Array<{ key: string; passed: boolean }> = [
    { key: 'fullName', passed: input.fullName.trim().length >= 2 },
    { key: 'mobileVerified', passed: input.mobileVerified },
    { key: 'email', passed: Boolean(input.email && input.email.trim().length > 0) },
    { key: 'emailVerified', passed: input.emailVerified },
    {
      key: 'defaultCity',
      passed: Boolean(input.defaultCity && input.defaultCity.trim().length > 0),
    },
    { key: 'savedLocation', passed: input.savedLocationsCount > 0 },
  ];

  const completedFields = checks.filter((c) => c.passed).map((c) => c.key);
  const missingFields = checks.filter((c) => !c.passed).map((c) => c.key);
  const percentage = Math.round((completedFields.length / checks.length) * 100);

  return {
    percentage,
    completedFields,
    missingFields,
    isBasicComplete: Boolean(input.fullName.trim().length >= 2 && input.defaultCity),
  };
}
