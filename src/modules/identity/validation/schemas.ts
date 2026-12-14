import { z } from 'zod';
import { serviceCitySchema } from '@/config/service-area';
import { SUPPORTED_LOCALES } from '@/config/locales';

export const passwordComplexitySchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one digit');

export const mobileInputSchema = z.string().trim().min(10).max(16);

/** Sign-up requires explicit acceptance of the Terms & Conditions and Privacy Policy. */
export const acceptedTermsSchema = z.literal(true, {
  message: 'You must accept the Terms & Conditions and Privacy Policy to create an account',
});

export const customerRegisterSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  mobileNumber: mobileInputSchema,
  email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
  password: passwordComplexitySchema,
  preferredLocale: z.enum(SUPPORTED_LOCALES).default('en'),
  defaultCity: serviceCitySchema.optional(),
  acceptedTerms: acceptedTermsSchema,
});

export const driverRegisterSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  mobileNumber: mobileInputSchema,
  email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
  password: passwordComplexitySchema,
  preferredLocale: z.enum(SUPPORTED_LOCALES).default('en'),
  primaryCity: serviceCitySchema.optional(),
  acceptedTerms: acceptedTermsSchema,
});

export const passwordLoginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or mobile number is required').max(150),
  password: z.string().min(1, 'Password is required').max(128),
  portal: z.enum(['CUSTOMER', 'DRIVER', 'ADMIN']).optional(),
});

export const otpRequestSchema = z.object({
  mobileNumber: mobileInputSchema,
  purpose: z.enum(['LOGIN', 'VERIFY_MOBILE']).default('LOGIN'),
  locale: z.enum(SUPPORTED_LOCALES).default('en'),
});

export const otpVerifySchema = z.object({
  mobileNumber: mobileInputSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
  purpose: z.enum(['LOGIN', 'VERIFY_MOBILE']).default('LOGIN'),
  portal: z.enum(['CUSTOMER', 'DRIVER']).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20, 'Invalid reset token'),
  newPassword: passwordComplexitySchema,
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(20, 'Invalid verification token'),
});

export const adminProvisionSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  mobileNumber: mobileInputSchema,
  password: passwordComplexitySchema,
  department: z.string().trim().max(80).optional(),
  isSuperAdmin: z.boolean().default(false),
});

export const updateUserStatusSchema = z.object({
  status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DISABLED']),
});
