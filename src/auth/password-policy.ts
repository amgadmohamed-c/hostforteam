export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Length-first policy (NIST-style): no composition rules, only length + a tiny deny-list. */
const COMMON = new Set(['password12', 'password123', '1234567890', 'qwertyuiop', 'iloveyou12', '0123456789']);

export function passwordProblem(password: string, email?: string): string | null {
  if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters`;
  if (password.length > PASSWORD_MAX) return `Password must be at most ${PASSWORD_MAX} characters`;
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return 'Password is too common';
  const local = (email?.split('@')[0] ?? '').toLowerCase();
  if (local.length >= 4 && lower.includes(local)) return 'Password must not contain your email name';
  return null;
}
