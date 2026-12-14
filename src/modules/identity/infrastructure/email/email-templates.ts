import type { EmailMessage } from './email-provider';

const BRAND = 'DriverSetu';

type Copy = {
  verifySubject: string;
  resetSubject: string;
  verifyIntro: string;
  resetIntro: string;
  verifyCta: string;
  resetCta: string;
  verifyNote: string;
  resetNote: string;
  ignore: string;
  fallback: string;
};

const EN: Copy = {
  verifySubject: 'Verify your DriverSetu email',
  resetSubject: 'Reset your DriverSetu password',
  verifyIntro:
    'Welcome to DriverSetu! Please confirm your email address to finish setting up your account.',
  resetIntro: 'We received a request to reset your DriverSetu password.',
  verifyCta: 'Verify email',
  resetCta: 'Reset password',
  verifyNote: 'This link is valid for 24 hours.',
  resetNote: 'This link is valid for 15 minutes and can be used once.',
  ignore: 'If you did not request this, you can safely ignore this email.',
  fallback: 'If the button does not work, copy and paste this link into your browser:',
};

const HI: Copy = {
  verifySubject: 'अपना DriverSetu ईमेल सत्यापित करें',
  resetSubject: 'अपना DriverSetu पासवर्ड रीसेट करें',
  verifyIntro: 'DriverSetu में आपका स्वागत है! अपना खाता पूरा करने के लिए कृपया अपना ईमेल पता सत्यापित करें।',
  resetIntro: 'हमें आपका DriverSetu पासवर्ड रीसेट करने का अनुरोध मिला है।',
  verifyCta: 'ईमेल सत्यापित करें',
  resetCta: 'पासवर्ड रीसेट करें',
  verifyNote: 'यह लिंक 24 घंटे तक मान्य है।',
  resetNote: 'यह लिंक 15 मिनट तक मान्य है और केवल एक बार उपयोग हो सकता है।',
  ignore: 'यदि आपने यह अनुरोध नहीं किया है, तो इस ईमेल को अनदेखा करें।',
  fallback: 'यदि बटन काम न करे, तो यह लिंक अपने ब्राउज़र में खोलें:',
};

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildActionLink(appUrl: string, message: EmailMessage): string {
  const base = appUrl.replace(/\/+$/, '');
  const path = message.template === 'EMAIL_VERIFICATION' ? 'verify-email' : 'reset-password';
  return `${base}/${message.locale}/${path}?token=${encodeURIComponent(message.token)}`;
}

export function renderEmail(
  message: EmailMessage,
  appUrl: string
): { subject: string; html: string; text: string } {
  const c = message.locale === 'hi' ? HI : EN;
  const isVerify = message.template === 'EMAIL_VERIFICATION';
  const link = buildActionLink(appUrl, message);
  const intro = isVerify ? c.verifyIntro : c.resetIntro;
  const cta = isVerify ? c.verifyCta : c.resetCta;
  const note = isVerify ? c.verifyNote : c.resetNote;
  const subject = isVerify ? c.verifySubject : c.resetSubject;

  const html = `<!doctype html><html><body style="margin:0;background:#f3f5fa;font-family:Arial,Helvetica,sans-serif;color:#1b2433">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#0b1f44;padding:20px 28px;color:#f0c24b;font-size:22px;font-weight:700">${BRAND}</td></tr>
<tr><td style="padding:28px">
<p style="font-size:15px;line-height:1.6;margin:0 0 20px">${esc(intro)}</p>
<p style="margin:0 0 20px"><a href="${esc(link)}" style="background:#d4a017;color:#0b1f44;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px;display:inline-block">${esc(cta)}</a></p>
<p style="font-size:13px;color:#5a6783;margin:0 0 8px">${esc(note)}</p>
<p style="font-size:13px;color:#5a6783;margin:0 0 16px">${esc(c.ignore)}</p>
<p style="font-size:12px;color:#8a95ad;margin:0;word-break:break-all">${esc(c.fallback)}<br>${esc(link)}</p>
</td></tr></table></td></tr></table></body></html>`;

  const text = `${intro}\n\n${cta}: ${link}\n\n${note}\n${c.ignore}\n\n— ${BRAND}`;
  return { subject, html, text };
}
