export interface Email {
  subject: string;
  text: string;
  html: string;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Tokens go in the URL fragment-free query string; the web app POSTs them to the API (never GET-consumed). */
export const verifyLink = (base: string, token: string): string => `${base.replace(/\/+$/, '')}/verify-email?token=${encodeURIComponent(token)}`;
export const resetLink = (base: string, token: string): string => `${base.replace(/\/+$/, '')}/reset-password?token=${encodeURIComponent(token)}`;

function layout(title: string, intro: string, link: string, cta: string, footer: string): Pick<Email, 'html' | 'text'> {
  return {
    text: `${title}\n\n${intro}\n\n${link}\n\n${footer}`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto"><h2>${esc(title)}</h2><p>${esc(intro)}</p><p><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;background:#0b6b3a;color:#fff;border-radius:6px;text-decoration:none">${esc(cta)}</a></p><p style="font-size:12px;color:#666">Or paste this link: ${esc(link)}</p><p style="font-size:12px;color:#666">${esc(footer)}</p></div>`,
  };
}

export function verificationEmail(base: string, token: string): Email {
  return {
    subject: 'Verify your email',
    ...layout('Verify your email', 'Confirm this address to finish setting up your account. The link works for 24 hours.', verifyLink(base, token), 'Verify email', "If you didn't create an account, ignore this email."),
  };
}
export function passwordResetEmail(base: string, token: string): Email {
  return {
    subject: 'Reset your password',
    ...layout('Reset your password', 'Use the link below to choose a new password. It works for 1 hour and only once. Resetting signs you out everywhere.', resetLink(base, token), 'Choose a new password', "If you didn't ask for this, ignore this email; your password is unchanged."),
  };
}
