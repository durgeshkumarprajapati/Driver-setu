/**
 * Legal identity details shown on the Terms, Privacy and Cancellation pages.
 * Fill these in Vercel (Environment Variables) — no code change needed. Anything left empty is
 * shown as a highlighted "[… — to be confirmed]" placeholder so it cannot be missed before launch.
 */
export const LEGAL_VERSION = '2026-12-10-draft-1';
export const LEGAL_LAST_UPDATED = '2026-12-10';
export const LEGAL_DOCS = ['terms', 'privacy', 'cancellation'] as const;
export type LegalDocKind = (typeof LEGAL_DOCS)[number];

const placeholder = (label: string) => `[${label} — to be confirmed]`;

export interface LegalDetails {
  business: string;
  address: string;
  grievanceName: string;
  grievanceEmail: string;
  supportEmail: string;
  supportPhone: string;
}

export function getLegalDetails(): LegalDetails {
  const e = process.env;
  return {
    business: e.NEXT_PUBLIC_LEGAL_BUSINESS_NAME?.trim() || placeholder('Legal business name'),
    address: e.NEXT_PUBLIC_LEGAL_ADDRESS?.trim() || placeholder('Registered address'),
    grievanceName:
      e.NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME?.trim() || placeholder('Grievance Officer name'),
    grievanceEmail:
      e.NEXT_PUBLIC_GRIEVANCE_OFFICER_EMAIL?.trim() || placeholder('Grievance Officer email'),
    supportEmail: e.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || placeholder('Support email'),
    supportPhone: e.NEXT_PUBLIC_SUPPORT_PHONE?.trim() || placeholder('Support phone'),
  };
}
