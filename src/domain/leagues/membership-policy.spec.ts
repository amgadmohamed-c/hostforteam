import { ConflictError, ForbiddenError } from '../errors';
import {
  assertCanRemove,
  assertCanSetRole,
  assertCanTransferOwnership,
  generateInviteCode,
  normalizeInviteCode,
} from './membership-policy';

describe('assertCanSetRole', () => {
  it('lets the owner promote a member while under the cap', () => {
    expect(() => assertCanSetRole('OWNER', 'MEMBER', 'ADMIN', 2)).not.toThrow();
  });
  it('blocks promotion at the cap (3 incl. owner)', () => {
    expect(() => assertCanSetRole('OWNER', 'MEMBER', 'ADMIN', 3)).toThrow(ConflictError);
  });
  it('re-setting an existing admin to ADMIN is not a new admin', () => {
    expect(() => assertCanSetRole('OWNER', 'ADMIN', 'ADMIN', 3)).not.toThrow();
  });
  it('demotion is always allowed for the owner', () => {
    expect(() => assertCanSetRole('OWNER', 'ADMIN', 'MEMBER', 3)).not.toThrow();
  });
  it('admins cannot change roles', () => {
    expect(() => assertCanSetRole('ADMIN', 'MEMBER', 'ADMIN', 0)).toThrow(ForbiddenError);
  });
  it('the owner role is only reachable through transfer', () => {
    expect(() => assertCanSetRole('OWNER', 'OWNER', 'MEMBER', 1)).toThrow(ForbiddenError);
    expect(() => assertCanSetRole('OWNER', 'ADMIN', 'OWNER', 1)).toThrow(ForbiddenError);
  });
});

describe('assertCanRemove', () => {
  it('owner removes admins and members', () => {
    expect(() => assertCanRemove('OWNER', 'ADMIN')).not.toThrow();
    expect(() => assertCanRemove('OWNER', 'MEMBER')).not.toThrow();
  });
  it('admin removes members only', () => {
    expect(() => assertCanRemove('ADMIN', 'MEMBER')).not.toThrow();
    expect(() => assertCanRemove('ADMIN', 'ADMIN')).toThrow(ForbiddenError);
  });
  it('nobody removes the owner', () => {
    expect(() => assertCanRemove('OWNER', 'OWNER')).toThrow(ForbiddenError);
    expect(() => assertCanRemove('ADMIN', 'OWNER')).toThrow(ForbiddenError);
  });
});

describe('assertCanTransferOwnership', () => {
  it('a member target would add an admin, so the cap applies', () => {
    expect(() => assertCanTransferOwnership('MEMBER', 3)).toThrow(ConflictError);
    expect(() => assertCanTransferOwnership('MEMBER', 2)).not.toThrow();
  });
  it('an existing admin target never changes the admin count', () => {
    expect(() => assertCanTransferOwnership('ADMIN', 3)).not.toThrow();
  });
});

describe('invite codes', () => {
  it('uses only unambiguous characters and the requested length', () => {
    for (let i = 0; i < 200; i++) expect(generateInviteCode(8)).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
  });
  it('normalises user input', () => {
    expect(normalizeInviteCode(' ab3d-k9xz ')).toBe('AB3DK9XZ');
  });
});
