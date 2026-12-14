import type { AppLocale } from '@/config/locales';
import { interpolate, lookupMessage } from '@/modules/notifications/domain/push-rules';

type Messages = Record<string, unknown>;

const LOADERS: Record<AppLocale, () => Promise<{ default: Messages }>> = {
  en: () => import('../../../../messages/en.json'),
  hi: () => import('../../../../messages/hi.json'),
  bn: () => import('../../../../messages/bn.json'),
  mr: () => import('../../../../messages/mr.json'),
  te: () => import('../../../../messages/te.json'),
  ta: () => import('../../../../messages/ta.json'),
  gu: () => import('../../../../messages/gu.json'),
  ur: () => import('../../../../messages/ur.json'),
  kn: () => import('../../../../messages/kn.json'),
  or: () => import('../../../../messages/or.json'),
  ml: () => import('../../../../messages/ml.json'),
};

/**
 * Renders a stored notification (i18n keys + params) in the recipient's language for channels
 * that need final text (push). Falls back to English, then to a neutral generic string.
 */
export async function renderNotificationText(
  locale: AppLocale,
  titleKey: string,
  bodyKey: string,
  params: Record<string, string | number | boolean>
): Promise<{ title: string; body: string }> {
  const [localized, english] = await Promise.all([
    LOADERS[locale]().then((m) => m.default),
    locale === 'en' ? Promise.resolve(null) : LOADERS.en().then((m) => m.default),
  ]);
  const pick = (key: string): string | null =>
    lookupMessage(localized, key) ?? (english ? lookupMessage(english, key) : null);

  const title = pick(titleKey);
  const body = pick(bodyKey);
  return {
    title: interpolate(title ?? 'DriverSetu', params),
    body: interpolate(body ?? 'You have a new notification.', params),
  };
}
