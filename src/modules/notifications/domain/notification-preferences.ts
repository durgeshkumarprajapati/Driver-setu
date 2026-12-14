/**
 * Pure rules for per-category notification preferences. No IO.
 *
 * Channels: only PUSH and EMAIL are user-controllable. IN-APP notifications are ALWAYS created and
 * are never suppressed by any preference.
 *
 * Effective preference for (user, category), applied in this order:
 *  1. LOCKED categories ignore every preference and legacy setting: push and email stay ON.
 *     SECURITY is locked for everyone; KYC is additionally locked for drivers.
 *  2. Otherwise start from the stored NotificationPreference row, or the default when none exists
 *     (push on, email on; OFFER defaults to off for both).
 *  3. Legacy CustomerPreference fields then can only turn channels OFF (never on):
 *       - emailNotifications = false          -> email OFF for every non-locked category
 *       - bookingUpdatesEnabled = false       -> push AND email OFF for BOOKING and TRIP
 *     So a channel is delivered only if the new matrix AND the legacy switches both allow it.
 */

export const NOTIFICATION_CATEGORIES = [
  'BOOKING',
  'TRIP',
  'PAYMENT',
  'KYC',
  'DISPUTE',
  'SECURITY',
  'OFFER',
] as const;

export type PreferenceCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export interface ChannelPreference {
  pushEnabled: boolean;
  emailEnabled: boolean;
}

/** The subset of CustomerPreference that interacts with the matrix. */
export interface LegacyNotificationSettings {
  emailNotifications: boolean;
  bookingUpdatesEnabled: boolean;
}

export interface EffectivePreference extends ChannelPreference {
  category: PreferenceCategory;
  /** Push/email cannot be switched off for this category. */
  locked: boolean;
  /** True when a legacy customer setting (not the matrix) is what turned the channel off. */
  legacyOff: { push: boolean; email: boolean };
}

export function isCategoryLocked(category: PreferenceCategory, isDriver: boolean): boolean {
  return category === 'SECURITY' || (category === 'KYC' && isDriver);
}

export function defaultPreference(category: PreferenceCategory): ChannelPreference {
  const on = category !== 'OFFER';
  return { pushEnabled: on, emailEnabled: on };
}

export function resolveEffectivePreference(input: {
  category: PreferenceCategory;
  isDriver: boolean;
  stored?: Partial<ChannelPreference> | null;
  legacy?: LegacyNotificationSettings | null;
}): EffectivePreference {
  const { category } = input;
  const locked = isCategoryLocked(category, input.isDriver);
  const noLegacy = { push: false, email: false };
  if (locked) {
    return { category, pushEnabled: true, emailEnabled: true, locked, legacyOff: noLegacy };
  }

  const base = defaultPreference(category);
  let pushEnabled = input.stored?.pushEnabled ?? base.pushEnabled;
  let emailEnabled = input.stored?.emailEnabled ?? base.emailEnabled;
  const legacyOff = { push: false, email: false };

  if (input.legacy) {
    if (!input.legacy.emailNotifications && emailEnabled) {
      emailEnabled = false;
      legacyOff.email = true;
    }
    if (!input.legacy.bookingUpdatesEnabled && (category === 'BOOKING' || category === 'TRIP')) {
      if (pushEnabled) legacyOff.push = true;
      if (emailEnabled) legacyOff.email = true;
      pushEnabled = false;
      emailEnabled = false;
    }
  }
  return { category, pushEnabled, emailEnabled, locked, legacyOff };
}

export function buildPreferenceMatrix(input: {
  isDriver: boolean;
  stored: ReadonlyArray<{ category: PreferenceCategory } & Partial<ChannelPreference>>;
  legacy?: LegacyNotificationSettings | null;
}): EffectivePreference[] {
  const byCategory = new Map(input.stored.map((r) => [r.category, r]));
  return NOTIFICATION_CATEGORIES.map((category) =>
    resolveEffectivePreference({
      category,
      isDriver: input.isDriver,
      stored: byCategory.get(category) ?? null,
      legacy: input.legacy ?? null,
    })
  );
}

/** Channels the user may NOT switch off for this category, as a user-facing reason code. */
export function lockReason(
  category: PreferenceCategory,
  isDriver: boolean
): 'SECURITY' | 'KYC' | null {
  if (!isCategoryLocked(category, isDriver)) return null;
  return category === 'SECURITY' ? 'SECURITY' : 'KYC';
}
