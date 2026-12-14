import { LifeBuoy, Mail } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export type HelpAudience = 'customer' | 'driver';

const FAQ_KEYS: Record<HelpAudience, readonly string[]> = {
  customer: ['startTrip', 'pay', 'problem', 'notifications'],
  driver: ['visibility', 'startTrip', 'cash', 'payouts'],
};

/**
 * Optional contact address from NEXT_PUBLIC_SUPPORT_EMAIL. Nothing is shown unless it is set and
 * valid: no contact detail, phone line or support hours are invented (see OPEN_BUSINESS_DECISIONS).
 */
export function getSupportEmail(): string | null {
  const v = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();
  return v && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v) ? v : null;
}

/** Help & Support: answers about the real flows plus a contact line only when one is configured. */
export async function HelpCenter({
  audience,
  supportEmail,
}: {
  audience: HelpAudience;
  supportEmail: string | null;
}) {
  const t = await getTranslations('help');
  const tDesk = await getTranslations('supportDesk');
  return (
    <div className="mx-auto w-full max-w-3xl flex flex-col gap-4">
      <section className="rounded-2xl bg-primary text-primary-foreground p-6 flex items-start gap-3">
        <LifeBuoy className="h-6 w-6 shrink-0 text-accent" aria-hidden="true" />
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-bold">{t('title')}</h1>
          <p className="mt-1 text-sm text-primary-foreground/80">{t('subtitle')}</p>
        </div>
      </section>

      <section
        aria-labelledby="help-faq"
        className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-2"
      >
        <h2 id="help-faq" className="font-heading text-lg font-bold text-primary">
          {t('faqHeading')}
        </h2>
        {FAQ_KEYS[audience].map((key) => (
          <details
            key={key}
            className="group rounded-lg border border-border bg-background px-4 py-3"
          >
            <summary className="cursor-pointer list-none text-sm font-semibold text-primary flex items-center justify-between gap-2">
              <span>{t(`${audience}.${key}Q`)}</span>
              <span
                aria-hidden="true"
                className="text-muted-foreground group-open:rotate-45 transition-transform"
              >
                +
              </span>
            </summary>
            <p className="mt-2 text-sm text-muted-foreground">{t(`${audience}.${key}A`)}</p>
          </details>
        ))}
      </section>

      <section
        aria-labelledby="help-contact"
        className="rounded-xl border border-border bg-surface-white p-4 flex flex-col gap-2"
      >
        <h2 id="help-contact" className="font-heading text-lg font-bold text-primary">
          {t('contactHeading')}
        </h2>
        <p className="text-sm text-muted-foreground">{t(`${audience}.contactInApp`)}</p>
        <Link
          href={`/${audience}/support`}
          className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
        >
          <LifeBuoy className="h-4 w-4 shrink-0" aria-hidden="true" />
          {tDesk('contactLink')}
        </Link>
        {supportEmail ? (
          <a
            href={`mailto:${supportEmail}`}
            className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline break-all"
          >
            <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t('emailUs', { email: supportEmail })}
          </a>
        ) : null}
      </section>
    </div>
  );
}
