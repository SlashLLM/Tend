import { describe, expect, it } from 'vitest';
import { MFA_PATHS, mfaRequiredFor, requiredRoles, ssoProviders } from './mfa';

describe('two-step sign-in and sign-on settings', () => {
  it('nobody is forced unless MFA_REQUIRED_ROLES says so', () => {
    expect(requiredRoles({})).toEqual([]);
    expect(mfaRequiredFor([{ role: 'leader', centre_id: 'c' }], {})).toBe(false);
  });

  it('forces the listed roles only (pilot: leaders, HQ, admins)', () => {
    const env = { MFA_REQUIRED_ROLES: 'Leader, hq ,admin,nonsense' };
    expect(requiredRoles(env)).toEqual(['leader', 'hq', 'admin']);
    expect(mfaRequiredFor([{ role: 'leader', centre_id: 'c' }], env)).toBe(true);
    expect(mfaRequiredFor([{ role: 'educator', centre_id: 'c' }], env)).toBe(false);
    expect(mfaRequiredFor([{ role: 'educator', centre_id: 'c' }, { role: 'admin', centre_id: null }], env)).toBe(true);
  });

  it('knows its own pages and the configured sign-on providers', () => {
    expect(MFA_PATHS.test('/mfa')).toBe(true);
    expect(MFA_PATHS.test('/mfa/setup')).toBe(true);
    expect(MFA_PATHS.test('/mfabulous')).toBe(false);
    expect(ssoProviders('azure, google, github, azure')).toEqual(['azure', 'google']);
    expect(ssoProviders(undefined)).toEqual([]);
  });
});
