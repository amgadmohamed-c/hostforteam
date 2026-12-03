import { randomInt } from 'crypto';
import { ConflictError, ForbiddenError } from '../errors';

export type Role = 'OWNER' | 'ADMIN' | 'MEMBER';
/** OWNER + ADMIN together may not exceed this (mirrors trg_admin_limit in integrity.sql). */
export const MAX_ADMINS_INCL_OWNER = 3;

export const isAdminRole = (r: Role): boolean => r === 'OWNER' || r === 'ADMIN';

/** Only the owner changes roles, only between ADMIN and MEMBER, never touching the owner. */
export function assertCanSetRole(actor: Role, target: Role, newRole: Role, activeAdminCount: number): void {
  if (actor !== 'OWNER') throw new ForbiddenError('OWNER_ONLY', 'Only the league owner can change roles');
  if (target === 'OWNER') throw new ForbiddenError('CANNOT_CHANGE_OWNER', 'Use ownership transfer to change the owner');
  if (newRole === 'OWNER') throw new ForbiddenError('USE_TRANSFER', 'Use ownership transfer to appoint a new owner');
  if (newRole === 'ADMIN' && target !== 'ADMIN' && activeAdminCount >= MAX_ADMINS_INCL_OWNER) {
    throw new ConflictError('ADMIN_LIMIT', `A league can have at most ${MAX_ADMINS_INCL_OWNER} admins including the owner`);
  }
}

/** Owner removes anyone else; admins remove plain members only; nobody removes the owner. */
export function assertCanRemove(actor: Role, target: Role): void {
  if (target === 'OWNER') throw new ForbiddenError('CANNOT_REMOVE_OWNER', 'The owner cannot be removed; transfer ownership first');
  if (actor === 'OWNER') return;
  if (actor === 'ADMIN' && target === 'MEMBER') return;
  throw new ForbiddenError('INSUFFICIENT_ROLE', 'You cannot remove this member');
}

/** After the swap the old owner becomes ADMIN, so a MEMBER target adds one admin. */
export function assertCanTransferOwnership(targetRole: Role, activeAdminCount: number): void {
  if (targetRole === 'MEMBER' && activeAdminCount >= MAX_ADMINS_INCL_OWNER) {
    throw new ConflictError('ADMIN_LIMIT', 'Promote-then-transfer would exceed the admin limit; demote an admin first');
  }
}

// No 0/O/1/I/L: invite codes get read aloud and typed on phones.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function generateInviteCode(length = 8, rand: (max: number) => number = randomInt): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[rand(ALPHABET.length)];
  return out;
}
export const normalizeInviteCode = (c: string): string => c.trim().toUpperCase().replace(/[\s-]/g, '');
