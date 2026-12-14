import type { OtpPurpose, UserRole } from '@/generated/prisma/client';
import { normalizeEmail, normalizeIndianMobile } from '@/modules/identity/domain/identifiers';
import { hashPassword, verifyPassword } from '@/modules/identity/domain/password';
import {
  constantTimeEqualHex,
  generateOpaqueToken,
  generateSixDigitOtp,
  hashOtpCode,
  hashToken,
} from '@/modules/identity/domain/tokens';
import { logger } from '@/shared/logger';
import { recordAuthAuditEvent } from '@/modules/identity/infrastructure/audit/audit-logger';
import {
  getEmailProvider,
  type EmailMessage,
} from '@/modules/identity/infrastructure/email/email-provider';
import { getOtpProvider } from '@/modules/identity/infrastructure/otp/otp-provider';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { prisma } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@/shared/errors';
import { createSessionForUser, revokeAllUserSessions, revokeSessionById } from './session-service';

export interface RequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
  correlationId?: string;
}

export interface AuthResult {
  user: {
    id: string;
    fullName: string;
    email: string | null;
    mobileNumber: string | null;
    roles: UserRole[];
    preferredLocale: string;
  };
  session: {
    rawToken: string;
    sessionId: string;
    expiresAt: Date;
  };
}

/** Email delivery must never break the user flow: log the failure and carry on. */
async function sendEmailSafely(message: EmailMessage): Promise<void> {
  try {
    await getEmailProvider().send(message);
  } catch (err) {
    logger.error('Email delivery failed', {
      template: message.template,
      provider: getEmailProvider().name,
      error: err instanceof Error ? err.message : 'unknown',
    });
  }
}

function getOtpSecretSalt(): string {
  const env = getEnv();
  return env.SESSION_SECRET ?? 'driversetu-dev-otp-salt-do-not-use-in-prod';
}

async function enforceRateLimit(key: string, limit: number, windowMs: number): Promise<void> {
  const limiter = getRateLimiter();
  const result = await limiter.consume(key, limit, windowMs);
  if (!result.allowed) {
    throw new AppError('VALIDATION_ERROR', 'Too many requests. Please try again later.', 429, {
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }
}

export async function registerCustomer(
  input: {
    fullName: string;
    mobileNumber: string;
    email?: string;
    password: string;
    preferredLocale: string;
    defaultCity?: string;
    /** Version of the Terms/Privacy the user accepted (set by the API after validation). */
    acceptedTermsVersion?: string;
  },
  meta: RequestMeta = {}
): Promise<AuthResult> {
  const normalizedMobile = normalizeIndianMobile(input.mobileNumber);
  const normalizedEmail = input.email ? normalizeEmail(input.email) : null;
  const passwordHash = await hashPassword(input.password);

  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ normalizedMobile }, ...(normalizedEmail ? [{ normalizedEmail }] : [])],
    },
    select: { id: true },
  });

  if (existing) {
    throw new ConflictError('An account with this mobile number or email already exists');
  }

  let pendingVerifyEmail: EmailMessage | null = null;
  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        fullName: input.fullName,
        mobileNumber: normalizedMobile,
        normalizedMobile,
        email: input.email ? input.email.trim() : null,
        normalizedEmail,
        passwordHash,
        status: 'ACTIVE',
        preferredLocale: input.preferredLocale,
        termsAcceptedAt: input.acceptedTermsVersion ? new Date() : null,
        termsVersion: input.acceptedTermsVersion ?? null,
        roleAssignments: {
          create: { role: 'CUSTOMER' },
        },
        customerProfile: {
          create: { defaultCity: input.defaultCity ?? null },
        },
      },
      include: { roleAssignments: { select: { role: true } } },
    });

    if (normalizedEmail) {
      const rawVerifyToken = generateOpaqueToken();
      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          normalizedEmail,
          tokenHash: hashToken(rawVerifyToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      pendingVerifyEmail = {
        to: normalizedEmail,
        subject: 'Verify your DriverSetu email',
        template: 'EMAIL_VERIFICATION',
        token: rawVerifyToken,
        locale: input.preferredLocale,
      };
    }

    return user;
  });

  if (pendingVerifyEmail) await sendEmailSafely(pendingVerifyEmail);

  const session = await createSessionForUser({
    userId: created.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  await recordAuthAuditEvent({
    actorUserId: created.id,
    targetUserId: created.id,
    eventType: 'USER_REGISTERED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { role: 'CUSTOMER' },
  });

  return {
    user: {
      id: created.id,
      fullName: created.fullName,
      email: created.email,
      mobileNumber: created.mobileNumber,
      roles: created.roleAssignments.map((r) => r.role),
      preferredLocale: created.preferredLocale,
    },
    session,
  };
}

export async function registerDriver(
  input: {
    fullName: string;
    mobileNumber: string;
    email?: string;
    password: string;
    preferredLocale: string;
    primaryCity?: string;
    acceptedTermsVersion?: string;
  },
  meta: RequestMeta = {}
): Promise<AuthResult> {
  const normalizedMobile = normalizeIndianMobile(input.mobileNumber);
  const normalizedEmail = input.email ? normalizeEmail(input.email) : null;
  const passwordHash = await hashPassword(input.password);

  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ normalizedMobile }, ...(normalizedEmail ? [{ normalizedEmail }] : [])],
    },
    select: { id: true },
  });

  if (existing) {
    throw new ConflictError('An account with this mobile number or email already exists');
  }

  let pendingVerifyEmail: EmailMessage | null = null;
  const created = await prisma.$transaction(async (tx) => {
    // Creating a driver account NEVER grants operational/KYC approval.
    const user = await tx.user.create({
      data: {
        fullName: input.fullName,
        mobileNumber: normalizedMobile,
        normalizedMobile,
        email: input.email ? input.email.trim() : null,
        normalizedEmail,
        passwordHash,
        status: 'ACTIVE',
        preferredLocale: input.preferredLocale,
        termsAcceptedAt: input.acceptedTermsVersion ? new Date() : null,
        termsVersion: input.acceptedTermsVersion ?? null,
        roleAssignments: {
          create: { role: 'DRIVER' },
        },
        driverProfile: {
          create: {
            onboardingStatus: 'REGISTERED',
            primaryCity: input.primaryCity ?? null,
          },
        },
      },
      include: { roleAssignments: { select: { role: true } } },
    });

    if (normalizedEmail) {
      const rawVerifyToken = generateOpaqueToken();
      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          normalizedEmail,
          tokenHash: hashToken(rawVerifyToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      pendingVerifyEmail = {
        to: normalizedEmail,
        subject: 'Verify your DriverSetu email',
        template: 'EMAIL_VERIFICATION',
        token: rawVerifyToken,
        locale: input.preferredLocale,
      };
    }

    return user;
  });

  if (pendingVerifyEmail) await sendEmailSafely(pendingVerifyEmail);

  const session = await createSessionForUser({
    userId: created.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  await recordAuthAuditEvent({
    actorUserId: created.id,
    targetUserId: created.id,
    eventType: 'USER_REGISTERED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { role: 'DRIVER', onboardingStatus: 'REGISTERED' },
  });

  return {
    user: {
      id: created.id,
      fullName: created.fullName,
      email: created.email,
      mobileNumber: created.mobileNumber,
      roles: created.roleAssignments.map((r) => r.role),
      preferredLocale: created.preferredLocale,
    },
    session,
  };
}

export async function loginWithPassword(
  input: {
    identifier: string;
    password: string;
    portal?: UserRole;
  },
  meta: RequestMeta = {}
): Promise<AuthResult> {
  const isEmail = input.identifier.includes('@');
  const normalizedKey = isEmail
    ? normalizeEmail(input.identifier)
    : normalizeIndianMobile(input.identifier);

  await enforceRateLimit(`login:${meta.ipAddress ?? 'local'}:${normalizedKey}`, 10, 15 * 60 * 1000);

  const user = await prisma.user.findFirst({
    where: isEmail ? { normalizedEmail: normalizedKey } : { normalizedMobile: normalizedKey },
    include: { roleAssignments: { select: { role: true } } },
  });

  const passwordValid = await verifyPassword(user?.passwordHash, input.password);

  if (!user || !passwordValid) {
    await recordAuthAuditEvent({
      actorUserId: user?.id ?? null,
      targetUserId: user?.id ?? null,
      eventType: 'LOGIN_FAILED',
      outcome: 'FAILURE',
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason: 'invalid_credentials' },
    });
    throw new UnauthorizedError('Invalid credentials');
  }

  if (user.status === 'SUSPENDED' || user.status === 'DISABLED') {
    await recordAuthAuditEvent({
      actorUserId: user.id,
      targetUserId: user.id,
      eventType: 'LOGIN_FAILED',
      outcome: 'BLOCKED',
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason: 'account_inactive', status: user.status },
    });
    throw new ForbiddenError('Account is not active');
  }

  const roles = user.roleAssignments.map((r) => r.role);
  if (input.portal && !roles.includes(input.portal)) {
    await recordAuthAuditEvent({
      actorUserId: user.id,
      targetUserId: user.id,
      eventType: 'LOGIN_FAILED',
      outcome: 'BLOCKED',
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason: 'portal_role_mismatch', requestedPortal: input.portal },
    });
    throw new ForbiddenError('Account does not have access to this portal');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const session = await createSessionForUser({
    userId: user.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  await recordAuthAuditEvent({
    actorUserId: user.id,
    targetUserId: user.id,
    eventType: 'LOGIN_SUCCEEDED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { method: 'password', portal: input.portal ?? roles[0] },
  });

  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      mobileNumber: user.mobileNumber,
      roles,
      preferredLocale: user.preferredLocale,
    },
    session,
  };
}

export async function requestMobileOtp(
  input: {
    mobileNumber: string;
    purpose: OtpPurpose;
    locale: string;
  },
  meta: RequestMeta = {}
): Promise<{ message: string; cooldownSeconds: number }> {
  const normalizedMobile = normalizeIndianMobile(input.mobileNumber);
  await enforceRateLimit(`otp-req:${normalizedMobile}`, 5, 15 * 60 * 1000);

  const now = new Date();
  const cooldownMs = 60 * 1000;

  const recentChallenge = await prisma.otpChallenge.findFirst({
    where: {
      normalizedMobile,
      purpose: input.purpose,
      consumedAt: null,
      invalidatedAt: null,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (recentChallenge && now.getTime() - recentChallenge.lastSentAt.getTime() < cooldownMs) {
    const waitSeconds = Math.ceil(
      (cooldownMs - (now.getTime() - recentChallenge.lastSentAt.getTime())) / 1000
    );
    throw new AppError('VALIDATION_ERROR', 'Please wait before requesting another OTP.', 429, {
      retryAfterSeconds: waitSeconds,
    });
  }

  const user = await prisma.user.findUnique({
    where: { normalizedMobile },
    select: { id: true, status: true },
  });

  const env = getEnv();
  const code = generateSixDigitOtp();
  const codeHash = hashOtpCode(code, getOtpSecretSalt());
  const expiresAt = new Date(now.getTime() + env.OTP_TTL_SECONDS * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.otpChallenge.updateMany({
      where: {
        normalizedMobile,
        purpose: input.purpose,
        consumedAt: null,
        invalidatedAt: null,
      },
      data: { invalidatedAt: now },
    });

    await tx.otpChallenge.create({
      data: {
        userId: user?.id ?? null,
        normalizedMobile,
        purpose: input.purpose,
        codeHash,
        expiresAt,
        lastSentAt: now,
        resendCount: recentChallenge ? recentChallenge.resendCount + 1 : 0,
      },
    });
  });

  // Always dispatch via OtpProvider when user exists; avoid leaking account existence in response.
  if (user && user.status !== 'SUSPENDED' && user.status !== 'DISABLED') {
    try {
      await getOtpProvider().sendOtp({
        normalizedMobile,
        code,
        purpose: input.purpose,
        locale: input.locale,
      });
    } catch (err) {
      // Do not reveal delivery failures (or account existence) to the caller; the user can retry.
      logger.error('OTP SMS delivery failed', {
        provider: getOtpProvider().name,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }

  await recordAuthAuditEvent({
    actorUserId: user?.id ?? null,
    targetUserId: user?.id ?? null,
    eventType: 'OTP_REQUESTED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { purpose: input.purpose },
  });

  return {
    message: 'If this mobile number is registered, a verification code has been sent.',
    cooldownSeconds: 60,
  };
}

export async function verifyMobileOtp(
  input: {
    mobileNumber: string;
    code: string;
    purpose: OtpPurpose;
    portal?: 'CUSTOMER' | 'DRIVER';
  },
  meta: RequestMeta = {}
): Promise<{ verified: true; authResult?: AuthResult }> {
  const normalizedMobile = normalizeIndianMobile(input.mobileNumber);
  await enforceRateLimit(`otp-verify:${normalizedMobile}`, 10, 15 * 60 * 1000);

  const now = new Date();
  const challenge = await prisma.otpChallenge.findFirst({
    where: {
      normalizedMobile,
      purpose: input.purpose,
      consumedAt: null,
      invalidatedAt: null,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!challenge || challenge.expiresAt <= now || challenge.attempts >= challenge.maxAttempts) {
    await recordAuthAuditEvent({
      actorUserId: challenge?.userId ?? null,
      targetUserId: challenge?.userId ?? null,
      eventType: 'OTP_VERIFICATION_FAILED',
      outcome: 'FAILURE',
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        reason: !challenge ? 'missing' : challenge.expiresAt <= now ? 'expired' : 'max_attempts',
      },
    });
    throw new UnauthorizedError('Invalid or expired verification code');
  }

  const candidateHash = hashOtpCode(input.code, getOtpSecretSalt());
  const matches = constantTimeEqualHex(candidateHash, challenge.codeHash);

  if (!matches) {
    await prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    await recordAuthAuditEvent({
      actorUserId: challenge.userId,
      targetUserId: challenge.userId,
      eventType: 'OTP_VERIFICATION_FAILED',
      outcome: 'FAILURE',
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason: 'code_mismatch' },
    });
    throw new UnauthorizedError('Invalid or expired verification code');
  }

  await prisma.otpChallenge.update({
    where: { id: challenge.id },
    data: { consumedAt: now },
  });

  const user = await prisma.user.findUnique({
    where: { normalizedMobile },
    include: { roleAssignments: { select: { role: true } } },
  });

  if (!user || user.status === 'SUSPENDED' || user.status === 'DISABLED') {
    throw new UnauthorizedError('Invalid or expired verification code');
  }

  const roles = user.roleAssignments.map((r) => r.role);
  if (input.portal && !roles.includes(input.portal)) {
    throw new ForbiddenError('Account does not have access to this portal');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      mobileVerifiedAt: user.mobileVerifiedAt ?? now,
      status: user.status === 'PENDING_VERIFICATION' ? 'ACTIVE' : user.status,
      lastLoginAt: now,
    },
  });

  await recordAuthAuditEvent({
    actorUserId: user.id,
    targetUserId: user.id,
    eventType: 'MOBILE_VERIFIED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { purpose: input.purpose },
  });

  if (input.purpose === 'LOGIN') {
    const session = await createSessionForUser({
      userId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    await recordAuthAuditEvent({
      actorUserId: user.id,
      targetUserId: user.id,
      eventType: 'LOGIN_SUCCEEDED',
      outcome: 'SUCCESS',
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { method: 'otp' },
    });

    return {
      verified: true,
      authResult: {
        user: {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          mobileNumber: user.mobileNumber,
          roles,
          preferredLocale: user.preferredLocale,
        },
        session,
      },
    };
  }

  return { verified: true };
}

export async function requestPasswordReset(
  emailInput: string,
  meta: RequestMeta = {}
): Promise<{ message: string }> {
  const normalizedEmail = normalizeEmail(emailInput);
  await enforceRateLimit(`pwd-reset:${normalizedEmail}`, 5, 15 * 60 * 1000);

  const user = await prisma.user.findUnique({
    where: { normalizedEmail },
    select: { id: true, preferredLocale: true, status: true },
  });

  if (user && user.status !== 'SUSPENDED' && user.status !== 'DISABLED') {
    const rawToken = generateOpaqueToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    await sendEmailSafely({
      to: normalizedEmail,
      subject: 'Reset your DriverSetu password',
      template: 'PASSWORD_RESET',
      token: rawToken,
      locale: user.preferredLocale,
    });

    await recordAuthAuditEvent({
      actorUserId: user.id,
      targetUserId: user.id,
      eventType: 'PASSWORD_RESET_REQUESTED',
      outcome: 'SUCCESS',
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  return {
    message: 'If an account with that email exists, password reset instructions have been sent.',
  };
}

export async function resetPasswordWithToken(
  input: { token: string; newPassword: string },
  meta: RequestMeta = {}
): Promise<void> {
  const tokenHash = hashToken(input.token);
  const now = new Date();

  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
  });

  if (!record || record.usedAt !== null || record.expiresAt <= now) {
    throw new ValidationError('Invalid or expired password reset token');
  }

  const newHash = await hashPassword(input.newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: now },
    });

    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash: newHash },
    });

    await tx.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: now },
    });
  });

  await recordAuthAuditEvent({
    actorUserId: record.userId,
    targetUserId: record.userId,
    eventType: 'PASSWORD_RESET_COMPLETED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function verifyEmailWithToken(
  rawToken: string,
  meta: RequestMeta = {}
): Promise<void> {
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const record = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash },
  });

  if (!record || record.usedAt !== null || record.expiresAt <= now) {
    throw new ValidationError('Invalid or expired email verification token');
  }

  await prisma.$transaction(async (tx) => {
    await tx.emailVerificationToken.update({
      where: { id: record.id },
      data: { usedAt: now },
    });
    await tx.user.update({
      where: { id: record.userId },
      data: { emailVerifiedAt: now },
    });
  });

  await recordAuthAuditEvent({
    actorUserId: record.userId,
    targetUserId: record.userId,
    eventType: 'EMAIL_VERIFIED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function logoutCurrentSession(
  sessionId: string,
  userId: string,
  meta: RequestMeta = {}
): Promise<void> {
  await revokeSessionById(sessionId);
  await recordAuthAuditEvent({
    actorUserId: userId,
    targetUserId: userId,
    eventType: 'LOGOUT',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function logoutAllDevices(userId: string, meta: RequestMeta = {}): Promise<number> {
  const revokedCount = await revokeAllUserSessions(userId);
  await recordAuthAuditEvent({
    actorUserId: userId,
    targetUserId: userId,
    eventType: 'SESSION_REVOKED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { scope: 'all_devices', revokedCount },
  });
  return revokedCount;
}

export async function provisionAdminAccount(
  input: {
    fullName: string;
    email: string;
    mobileNumber: string;
    password: string;
    department?: string;
    isSuperAdmin?: boolean;
  },
  actorUserId: string | null,
  meta: RequestMeta = {}
): Promise<{ id: string; email: string; mobileNumber: string | null }> {
  const normalizedEmail = normalizeEmail(input.email);
  const normalizedMobile = normalizeIndianMobile(input.mobileNumber);
  const passwordHash = await hashPassword(input.password);

  if (actorUserId && input.isSuperAdmin) {
    const actorAdmin = await prisma.adminProfile.findUnique({
      where: { userId: actorUserId },
      select: { isSuperAdmin: true },
    });
    if (!actorAdmin?.isSuperAdmin) {
      throw new ForbiddenError('Only a Super Admin may provision another Super Admin');
    }
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ normalizedEmail }, { normalizedMobile }] },
    select: { id: true },
  });
  if (existing) {
    throw new ConflictError('User with this email or mobile number already exists');
  }

  const created = await prisma.user.create({
    data: {
      fullName: input.fullName,
      email: input.email.trim(),
      normalizedEmail,
      mobileNumber: normalizedMobile,
      normalizedMobile,
      passwordHash,
      status: 'ACTIVE',
      preferredLocale: 'en',
      emailVerifiedAt: new Date(),
      mobileVerifiedAt: new Date(),
      roleAssignments: {
        create: { role: 'ADMIN', assignedById: actorUserId },
      },
      adminProfile: {
        create: {
          department: input.department ?? 'Operations',
          isSuperAdmin: input.isSuperAdmin ?? false,
        },
      },
    },
    select: { id: true, email: true, mobileNumber: true },
  });

  await recordAuthAuditEvent({
    actorUserId,
    targetUserId: created.id,
    eventType: 'ADMIN_ACCOUNT_CREATED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { isSuperAdmin: input.isSuperAdmin ?? false },
  });

  if (actorUserId) {
    await prisma.adminAuditLog.create({
      data: {
        adminUserId: actorUserId,
        action: 'ADMIN_ACCOUNT_PROVISIONED',
        targetType: 'User',
        targetId: created.id,
        metadataJson: { isSuperAdmin: input.isSuperAdmin ?? false },
      },
    });
  }

  return {
    id: created.id,
    email: created.email ?? normalizedEmail,
    mobileNumber: created.mobileNumber,
  };
}

export async function updateUserAccountStatus(
  targetUserId: string,
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'DISABLED',
  actorUserId: string,
  meta: RequestMeta = {}
): Promise<void> {
  if (actorUserId === targetUserId && status !== 'ACTIVE') {
    throw new ForbiddenError('Administrators cannot suspend or disable their own account');
  }

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      status: true,
      roleAssignments: { select: { role: true } },
    },
  });
  if (!target) {
    throw new NotFoundError('User not found');
  }

  const isTargetAdmin = target.roleAssignments.some((r) => r.role === 'ADMIN');

  await prisma.$transaction(
    async (tx) => {
      if (isTargetAdmin && status !== 'ACTIVE') {
        const remainingActiveAdmins = await tx.userRoleAssignment.count({
          where: {
            role: 'ADMIN',
            userId: { not: targetUserId },
            user: { status: 'ACTIVE' },
          },
        });
        if (remainingActiveAdmins === 0) {
          throw new ConflictError('Cannot suspend or disable the last active administrator');
        }
      }

      await tx.user.update({
        where: { id: targetUserId },
        data: { status },
      });
      if (status === 'SUSPENDED' || status === 'DISABLED') {
        await tx.session.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await tx.adminAuditLog.create({
        data: {
          adminUserId: actorUserId,
          action: 'ADMIN_USER_STATUS_UPDATED',
          targetType: 'User',
          targetId: targetUserId,
          metadataJson: { previousStatus: target.status, nextStatus: status },
        },
      });
    },
    { isolationLevel: 'Serializable' }
  );

  await recordAuthAuditEvent({
    actorUserId,
    targetUserId,
    eventType: 'SESSION_REVOKED',
    outcome: 'SUCCESS',
    correlationId: meta.correlationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { statusUpdatedTo: status },
  });
}
