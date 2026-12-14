'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

/** Required "I agree" checkbox on both registration forms (links open in a new tab). */
export function TermsConsent({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const t = useTranslations('legal');
  const linkClass = 'font-semibold text-primary underline';
  return (
    <div className="flex items-start gap-2 text-sm">
      <input
        id="reg-terms"
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4 accent-[var(--primary)]"
        data-testid="terms-consent"
      />
      <label htmlFor="reg-terms" className="text-foreground">
        {t('agreeLabel')}{' '}
        <Link href="/legal/terms" target="_blank" className={linkClass}>
          {t('termsTitle')}
        </Link>{' '}
        {t('andWord')}{' '}
        <Link href="/legal/privacy" target="_blank" className={linkClass}>
          {t('privacyTitle')}
        </Link>
      </label>
    </div>
  );
}
