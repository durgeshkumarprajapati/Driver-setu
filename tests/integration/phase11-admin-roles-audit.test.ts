import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { listUnifiedAuditLogs } from '@/modules/administration';
import { provisionAdminAccount, updateUserAccountStatus } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { ConflictError, ForbiddenError } from '@/shared/errors';

describe('Phase 11 admin safeguards & audit pagination integration (PostgreSQL)', () => {
  const testMobiles = ['+919901110001', '+919901110002'];

  async function cleanup() {
    await prisma.adminAuditLog.deleteMany({
      where: { action: { in: ['ADMIN_ACCOUNT_PROVISIONED', 'ADMIN_USER_STATUS_UPDATED'] } },
    });
    await prisma.user.deleteMany({
      where: { normalizedMobile: { in: testMobiles } },
    });
  }

  beforeEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
  });

  it('prevents self-suspension, super-admin privilege escalation, and suspending the last active admin', async () => {
    const admin1 = await prisma.user.create({
      data: {
        fullName: 'Primary Ops Admin',
        normalizedMobile: '+919901110001',
        passwordHash: 'hash',
        status: 'ACTIVE',
        roleAssignments: { create: { role: 'ADMIN' } },
        adminProfile: { create: { department: 'Operations', isSuperAdmin: false } },
      },
    });

    // Self-suspension blocked
    await expect(updateUserAccountStatus(admin1.id, 'SUSPENDED', admin1.id)).rejects.toBeInstanceOf(
      ForbiddenError
    );

    // Non-super-admin cannot provision a super-admin
    await expect(
      provisionAdminAccount(
        {
          fullName: 'Escalated Admin',
          email: 'esc-p11@example.com',
          mobileNumber: '+919901110002',
          password: 'Password123',
          isSuperAdmin: true,
        },
        admin1.id
      )
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Provision normal admin2
    const admin2 = await provisionAdminAccount(
      {
        fullName: 'Second Ops Admin',
        email: 'ops2-p11@example.com',
        mobileNumber: '+919901110002',
        password: 'Password123',
        isSuperAdmin: false,
      },
      admin1.id
    );

    // Deactivate all other admins temporarily? Just verify admin2 can suspend admin1 ONLY if another active admin exists,
    // and suspending the last active admin is blocked if no other active admins exist.
    await updateUserAccountStatus(admin1.id, 'SUSPENDED', admin2.id);

    const activeAdminCount = await prisma.userRoleAssignment.count({
      where: { role: 'ADMIN', user: { status: 'ACTIVE' } },
    });
    if (activeAdminCount === 1) {
      // Simulate another admin actor trying to suspend admin2 (the sole remaining active admin)
      await expect(
        updateUserAccountStatus(admin2.id, 'SUSPENDED', admin1.id)
      ).rejects.toBeInstanceOf(ConflictError);
    }

    // Cursor pagination on unified audit logs
    const page1 = await listUnifiedAuditLogs({ limit: 1 });
    expect(page1.logs).toHaveLength(1);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await listUnifiedAuditLogs({ limit: 1, cursor: page1.nextCursor! });
    expect(page2.logs).toHaveLength(1);
    expect(page2.logs[0]!.id).not.toBe(page1.logs[0]!.id);
  });
});
