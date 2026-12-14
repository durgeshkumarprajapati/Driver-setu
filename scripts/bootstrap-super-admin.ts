import 'dotenv/config';
import { prisma } from '../src/shared/database/prisma';
import { provisionAdminAccount } from '../src/modules/identity/application/auth-service';
import { passwordComplexitySchema } from '../src/modules/identity/validation/schemas';

/**
 * Controlled one-time Super-Admin bootstrap script.
 * Never hardcodes default credentials.
 * Usage:
 *   BOOTSTRAP_ADMIN_NAME="..." BOOTSTRAP_ADMIN_EMAIL="..." BOOTSTRAP_ADMIN_MOBILE="+91..." BOOTSTRAP_ADMIN_PASSWORD="..." npx tsx scripts/bootstrap-super-admin.ts
 */
async function main() {
  const existingSuperAdmin = await prisma.adminProfile.findFirst({
    where: { isSuperAdmin: true },
    select: { id: true },
  });

  if (existingSuperAdmin) {
    console.error('Aborted: A super-admin account already exists.');
    process.exit(1);
  }

  const fullName = process.env['BOOTSTRAP_ADMIN_NAME'];
  const email = process.env['BOOTSTRAP_ADMIN_EMAIL'];
  const mobileNumber = process.env['BOOTSTRAP_ADMIN_MOBILE'];
  const password = process.env['BOOTSTRAP_ADMIN_PASSWORD'];

  if (!fullName || !email || !mobileNumber || !password) {
    console.error(
      'Missing required environment variables: BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_MOBILE, BOOTSTRAP_ADMIN_PASSWORD'
    );
    process.exit(1);
  }

  passwordComplexitySchema.parse(password);

  const admin = await provisionAdminAccount(
    {
      fullName,
      email,
      mobileNumber,
      password,
      department: 'Platform Security',
      isSuperAdmin: true,
    },
    null
  );

  console.info(`Super-admin provisioned with id=${admin.id}`);
}

main()
  .catch((err) => {
    console.error('Bootstrap failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
