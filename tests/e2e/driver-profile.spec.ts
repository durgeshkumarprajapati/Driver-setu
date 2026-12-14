import { expect, test, type Page } from '@playwright/test';

async function registerDriver(page: Page, name = 'Profile Wizard Driver') {
  const mobile = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.goto('/en/driver/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#driver-reg-name').fill(name);
  await page.locator('#driver-reg-mobile').fill(mobile);
  await page.locator('#driver-reg-password').fill('DriverPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });
  return mobile;
}

const profile = {
  primaryCity: 'Jabalpur',
  experienceYears: 6,
  languagesSpoken: ['hi', 'en'],
  transmissionExpertise: ['MANUAL'],
  serviceLocalities: ['Bandra'],
};

test.describe('Driver profile API', () => {
  test('requires a signed-in driver and never accepts visibility or status fields', async ({
    page,
    request,
  }) => {
    expect((await request.get('/api/driver/profile')).status()).toBe(401);
    expect((await request.put('/api/driver/profile', { data: profile })).status()).toBe(401);

    await registerDriver(page);
    const get = await page.request.get('/api/driver/profile');
    expect(get.status()).toBe(200);
    expect(get.headers()['cache-control']).toContain('no-store');

    expect(
      (
        await page.request.put('/api/driver/profile', { data: { ...profile, experienceYears: 99 } })
      ).status()
    ).toBe(400);
    expect(
      (
        await page.request.put('/api/driver/profile', { data: { ...profile, languagesSpoken: [] } })
      ).status()
    ).toBe(400);
    for (const extra of [
      { isPublicVisible: true },
      { isOperationallyEligible: true },
      { onboardingStatus: 'APPROVED' },
    ]) {
      expect(
        (await page.request.put('/api/driver/profile', { data: { ...profile, ...extra } })).status()
      ).toBe(400);
    }
    expect(
      (
        await page.request.put('/api/driver/profile', {
          data: profile,
          headers: { Origin: 'https://evil.example' },
        })
      ).status()
    ).toBe(403);

    const ok = await page.request.put('/api/driver/profile', { data: profile });
    expect(ok.status()).toBe(200);
    const saved = (await ok.json()) as {
      profile: { onboardingStatus: string; languagesSpoken: string[] };
    };
    expect(saved.profile.onboardingStatus).toBe('REGISTERED'); // saving never publishes the driver
    expect(saved.profile.languagesSpoken).toEqual(['hi', 'en']);
  });

  test('blocks customers from the driver profile API', async ({ page }) => {
    const mobile = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Profile Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('CustomerPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });
    expect((await page.request.get('/api/driver/profile')).status()).toBe(403);
    expect((await page.request.put('/api/driver/profile', { data: profile })).status()).toBe(403);
  });
});

test.describe('Partner registration wizard', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('walks the three steps, saves the profile, and stops prompting once complete', async ({
    page,
  }) => {
    await registerDriver(page);

    // New driver is prompted to complete the profile
    await expect(page.getByTestId('complete-profile-cta')).toBeVisible();
    await page.getByTestId('complete-profile-cta').click();
    await expect(page).toHaveURL(/\/en\/driver\/register$/);
    await expect(page.getByText('Step 1 of 3')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Personal details' })).toBeVisible();

    // Step 1: validation blocks an empty form
    await page.getByTestId('wizard-continue-kyc').click();
    await expect(page.getByText('Select at least one language.')).toBeVisible();
    await expect(page.getByText('Step 1 of 3')).toBeVisible();

    await page.getByTestId('profile-years').fill('6');
    await page.getByTestId('profile-localities').fill('Andheri West, Bandra');
    await page.getByTestId('profile-lang-hi').click();
    await page.getByTestId('profile-lang-en').click();
    await expect(page.getByTestId('profile-lang-hi')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('wizard-continue-kyc').click();

    // Step 2: the existing private KYC submission form
    await expect(page.getByText('Step 2 of 3')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit for Review' })).toBeVisible();
    await page.getByRole('button', { name: 'Next: Vehicles' }).click();

    // Step 3: needs a transmission type, then saves
    await expect(page.getByText('Step 3 of 3')).toBeVisible();
    await page.getByTestId('profile-save').click();
    await expect(page.getByText('Select at least one transmission type.')).toBeVisible();
    await page.getByTestId('profile-trans-MANUAL').check();
    await page.getByTestId('profile-save').click();
    await expect(page.getByText('Profile saved.')).toBeVisible();
    await expect(page.getByText(/does not make you visible/)).toBeVisible();

    // Persisted on the server, and the dashboard prompt is gone
    const saved = (await (await page.request.get('/api/driver/profile')).json()) as {
      profile: {
        primaryCity: string;
        experienceYears: number;
        languagesSpoken: string[];
        transmissionExpertise: string[];
        serviceLocalities: string[];
        onboardingStatus: string;
      };
    };
    expect(saved.profile).toMatchObject({
      primaryCity: 'Jabalpur',
      experienceYears: 6,
      languagesSpoken: ['hi', 'en'],
      transmissionExpertise: ['MANUAL'],
      serviceLocalities: ['Andheri West', 'Bandra'],
      onboardingStatus: 'REGISTERED',
    });
    await page.goto('/en/driver');
    await expect(page.getByTestId('complete-profile-cta')).toHaveCount(0);

    // Reopening the wizard shows the saved values
    await page.goto('/en/driver/register');
    await expect(page.getByTestId('profile-city')).toHaveValue('Jabalpur');
    await expect(page.getByTestId('profile-lang-hi')).toHaveAttribute('aria-pressed', 'true');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
  });

  test('renders right-to-left in Urdu', async ({ page }) => {
    await registerDriver(page);
    await page.goto('/ur/driver/register');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
    await expect(page.getByText('پارٹنر رجسٹریشن').first()).toBeVisible();
  });
});
