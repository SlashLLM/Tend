import type { Membership, Role } from './roles';

/**
 * Two-step sign-in (PRD M9 "Sign-on and MFA: Microsoft or Google, MFA for leaders"; §11 "MFA for
 * leaders in the pilot"). Which roles MUST set up an authenticator app is configuration:
 * MFA_REQUIRED_ROLES="leader,hq,admin" in the pilot; empty (nobody forced) for the demo.
 * Anyone may still turn it on for themselves.
 */
const ROLES: Role[] = ['educator', 'leader', 'mentor', 'hq', 'admin'];

export function requiredRoles(env: Record<string, string | undefined> = process.env): Role[] {
  return (env.MFA_REQUIRED_ROLES ?? '')
    .split(',')
    .map((r) => r.trim().toLowerCase())
    .filter((r): r is Role => (ROLES as string[]).includes(r));
}

export function mfaRequiredFor(memberships: Membership[], env: Record<string, string | undefined> = process.env): boolean {
  const roles = requiredRoles(env);
  return memberships.some((m) => roles.includes(m.role));
}

/** Where the step-up and setup pages live (reachable at AAL1, before the second step). */
export const MFA_PATHS = /^\/mfa(\/|$)/;

/** Microsoft / Google sign-on offered on the sign-in page, from NEXT_PUBLIC_SSO_PROVIDERS="azure,google". */
export function ssoProviders(value: string | undefined = process.env.NEXT_PUBLIC_SSO_PROVIDERS): ('azure' | 'google')[] {
  return [...new Set((value ?? '').split(',').map((p) => p.trim().toLowerCase()))].filter((p): p is 'azure' | 'google' => p === 'azure' || p === 'google');
}
