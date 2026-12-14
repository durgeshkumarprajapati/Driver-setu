import 'dotenv/config';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppEnvironment, PrismaClient } from '../src/generated/prisma/client';
import { buildPgPoolConfig, type DatabaseSslMode } from '../src/shared/database/connection-config';

async function main() {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run prisma/seed.ts');
  }

  const pool = new Pool(
    buildPgPoolConfig(databaseUrl, {
      sslMode: process.env['DATABASE_SSL'] as DatabaseSslMode | undefined,
      ca: process.env['DATABASE_SSL_CA'],
    })
  );
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    const demoSettings = [
      {
        key: 'pricing.demo.city_hourly_base_paise',
        valueJson: {
          amountPaise: 29900,
          currency: 'INR',
          label: 'Demo City Hourly Base (Unconfirmed)',
        },
        description: 'Clearly labeled demo base hourly rate in paise; admin-configurable.',
        isDemoData: true,
        environment: AppEnvironment.DEMO,
      },
      {
        key: 'pricing.demo.platform_commission_bps',
        valueJson: { basisPoints: 1500, note: 'Configurable until 5% vs 15% is confirmed' },
        description: 'Demo platform commission in basis points (1500 bps = 15%).',
        isDemoData: true,
        environment: AppEnvironment.DEMO,
      },
      {
        key: 'features.demo.public_metrics_banner',
        valueJson: { showDemoDisclaimer: true },
        description: 'Marks public city/driver counts as demo placeholders.',
        isDemoData: true,
        environment: AppEnvironment.DEMO,
      },
    ];

    for (const item of demoSettings) {
      await prisma.systemSetting.upsert({
        where: { key: item.key },
        update: {
          valueJson: item.valueJson,
          description: item.description,
          isDemoData: item.isDemoData,
          environment: item.environment,
        },
        create: item,
      });
    }

    // Clearly labeled demo drivers for Phase 4 discovery evaluation (no fake ratings, no hardcoded passwords).
    const demoDrivers = [
      {
        mobile: '+919000000101',
        fullName: 'Rajeshwar Kulkarni (Demo)',
        displayName: 'Rajeshwar Kulkarni',
        primaryCity: 'Jabalpur',
        area: 'Napier Town',
        state: 'Madhya Pradesh',
        experienceYears: 11,
        languagesSpoken: ['hi', 'en'],
        transmissionExpertise: ['MANUAL', 'AUTOMATIC'],
        bio: 'Demo chauffeur profile experienced in city & expressway driving for sedans and SUVs.',
      },
      {
        mobile: '+919000000102',
        fullName: 'Arvind Nair (Demo)',
        displayName: 'Arvind Nair',
        primaryCity: 'Jabalpur',
        area: 'Vijay Nagar',
        state: 'Madhya Pradesh',
        experienceYears: 7,
        languagesSpoken: ['hi', 'en'],
        transmissionExpertise: ['AUTOMATIC'],
        bio: 'Demo chauffeur profile specializing in automatic luxury and executive vehicles.',
      },
    ];

    const now = new Date();
    const availStart = new Date(now.getTime() + 60 * 60 * 1000); // +1 hour
    const availEnd = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000); // +14 days

    for (const d of demoDrivers) {
      const user = await prisma.user.upsert({
        where: { normalizedMobile: d.mobile },
        update: { fullName: d.fullName, status: 'ACTIVE' },
        create: {
          fullName: d.fullName,
          mobileNumber: d.mobile,
          normalizedMobile: d.mobile,
          status: 'ACTIVE',
          preferredLocale: 'en',
          roleAssignments: { create: { role: 'DRIVER' } },
        },
      });

      const profile = await prisma.driverProfile.upsert({
        where: { userId: user.id },
        update: {
          displayName: d.displayName,
          primaryCity: d.primaryCity,
          experienceYears: d.experienceYears,
          languagesSpoken: d.languagesSpoken,
          transmissionExpertise: d.transmissionExpertise,
          bio: d.bio,
          isPublicVisible: true,
          isOperationallyEligible: true,
          isDemoData: true,
        },
        create: {
          userId: user.id,
          onboardingStatus: 'APPROVED',
          displayName: d.displayName,
          primaryCity: d.primaryCity,
          experienceYears: d.experienceYears,
          languagesSpoken: d.languagesSpoken,
          transmissionExpertise: d.transmissionExpertise,
          bio: d.bio,
          isPublicVisible: true,
          isOperationallyEligible: true,
          isDemoData: true,
        },
      });

      // Drop service areas from earlier seeds (e.g. other cities): the launch area is Jabalpur only.
      await prisma.driverServiceArea.deleteMany({
        where: {
          driverProfileId: profile.id,
          NOT: { city: d.primaryCity, area: d.area },
        },
      });

      await prisma.driverServiceArea.upsert({
        where: {
          driverProfileId_city_area: {
            driverProfileId: profile.id,
            city: d.primaryCity,
            area: d.area,
          },
        },
        update: {},
        create: {
          driverProfileId: profile.id,
          city: d.primaryCity,
          area: d.area,
          state: d.state,
        },
      });

      const existingAvail = await prisma.driverAvailability.findFirst({
        where: { driverProfileId: profile.id },
      });
      if (existingAvail) {
        // Keep the demo window rolling so the demo drivers are always bookable.
        await prisma.driverAvailability.update({
          where: { id: existingAvail.id },
          data: { startAt: availStart, endAt: availEnd, status: 'AVAILABLE' },
        });
      } else {
        await prisma.driverAvailability.create({
          data: {
            driverProfileId: profile.id,
            startAt: availStart,
            endAt: availEnd,
            status: 'AVAILABLE',
            note: 'Demo availability window',
          },
        });
      }
    }

    console.info(
      `Seeded ${demoSettings.length} SystemSetting and ${demoDrivers.length} demo DriverProfile records.`
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
