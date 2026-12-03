import { DEFAULT_RULE_CONFIG } from '../rules/defaults';
import { RuleConfig } from '../rules/schema';
import { SquadMember } from '../squad/validate-squad';
import { applyTransfer, IncomingPlayer } from './apply-transfer';

const rules = DEFAULT_RULE_CONFIG;
const m = (id: string, slot: 'STARTER' | 'SUBSTITUTE', pos: 'GK' | 'DEF' | 'MID' | 'ST' = 'MID'): SquadMember => ({
  playerId: id, slot, assignedPosition: pos, primaryPosition: pos, secondaryPosition: null, eligible: true,
});
const inc = (id: string, pos: 'GK' | 'DEF' | 'MID' | 'ST' = 'MID', eligible = true, sec: 'GK' | 'DEF' | 'MID' | 'ST' | null = null): IncomingPlayer => ({
  playerId: id, primaryPosition: pos, secondaryPosition: sec, eligible,
});
const full = () => [m('a', 'STARTER'), m('b', 'STARTER'), m('c', 'STARTER'), m('d', 'STARTER'), m('e', 'STARTER'), m('s', 'SUBSTITUTE')];
const constrained: RuleConfig = {
  ...rules,
  formation: { ...rules.formation, positionConstraints: { enabled: true, starters: { GK: { min: 1, max: 1 }, DEF: { min: 0, max: 5 }, MID: { min: 0, max: 5 }, ST: { min: 0, max: 5 } } } },
};

describe('applyTransfer', () => {
  it('first buy goes to STARTER while there is room, then SUBSTITUTE', () => {
    expect(applyTransfer([], { playerIn: inc('x') }, rules)[0]?.slot).toBe('STARTER');
    const five = [m('a', 'STARTER'), m('b', 'STARTER'), m('c', 'STARTER'), m('d', 'STARTER'), m('e', 'STARTER')];
    expect(applyTransfer(five, { playerIn: inc('x') }, rules).find((x) => x.playerId === 'x')?.slot).toBe('SUBSTITUTE');
  });
  it('rejects buying into a full squad', () => {
    expect(() => applyTransfer(full(), { playerIn: inc('x') }, rules)).toThrow(expect.objectContaining({ code: 'SQUAD_FULL' }));
  });
  it('replacement inherits slot and keeps assigned position when the newcomer can play it', () => {
    const next = applyTransfer(full(), { playerOutId: 'c', playerIn: inc('x', 'DEF', true, 'MID') }, rules);
    const x = next.find((p) => p.playerId === 'x')!;
    expect(x.slot).toBe('STARTER');
    expect(x.assignedPosition).toBe('MID');
    expect(next.find((p) => p.playerId === 'c')).toBeUndefined();
  });
  it('replacement falls back to the newcomer primary position', () => {
    const x = applyTransfer(full(), { playerOutId: 'c', playerIn: inc('x', 'ST') }, rules).find((p) => p.playerId === 'x')!;
    expect(x.assignedPosition).toBe('ST');
  });
  it('pure sale just removes the player', () => {
    expect(applyTransfer(full(), { playerOutId: 's' }, rules)).toHaveLength(5);
  });
  it('rejects selling someone you do not own, duplicates, and self-swaps', () => {
    expect(() => applyTransfer(full(), { playerOutId: 'zzz' }, rules)).toThrow(expect.objectContaining({ code: 'PLAYER_OUT_NOT_IN_SQUAD' }));
    expect(() => applyTransfer(full(), { playerOutId: 'a', playerIn: inc('b') }, rules)).toThrow(expect.objectContaining({ code: 'PLAYER_ALREADY_IN_SQUAD' }));
    expect(() => applyTransfer(full(), { playerOutId: 'a', playerIn: inc('a') }, rules)).toThrow(expect.objectContaining({ code: 'INVALID_TRANSFER' }));
    expect(() => applyTransfer(full(), {}, rules)).toThrow(expect.objectContaining({ code: 'INVALID_TRANSFER' }));
  });
  it('rejects an ineligible INCOMING player but lets you sell an ineligible one you own', () => {
    expect(() => applyTransfer([], { playerIn: inc('x', 'MID', false) }, rules)).toThrow(expect.objectContaining({ code: 'SQUAD_INVALID' }));
    const owned = [{ ...m('a', 'STARTER'), eligible: false }];
    expect(applyTransfer(owned.map((o) => ({ ...o, eligible: true })), { playerOutId: 'a' }, rules)).toHaveLength(0);
  });
  it('enforces positional constraints when enabled', () => {
    const squad = [m('g', 'STARTER', 'GK')];
    expect(() => applyTransfer(squad, { playerIn: inc('g2', 'GK') }, constrained)).toThrow(expect.objectContaining({ code: 'SQUAD_INVALID' }));
    expect(applyTransfer(squad, { playerIn: inc('d1', 'DEF') }, constrained)).toHaveLength(2);
  });
  it('replacement may not name a different slot', () => {
    expect(() => applyTransfer(full(), { playerOutId: 'a', playerIn: inc('x'), slot: 'SUBSTITUTE' }, rules)).toThrow(expect.objectContaining({ code: 'INVALID_TRANSFER' }));
  });
  it('does not mutate its input', () => {
    const squad = full();
    const snapshot = JSON.stringify(squad);
    applyTransfer(squad, { playerOutId: 'a', playerIn: inc('x') }, rules);
    expect(JSON.stringify(squad)).toBe(snapshot);
  });
});
