import { Position } from '../common';
import { DEFAULT_RULE_CONFIG } from '../rules/defaults';
import { resolveRuleConfig } from '../rules/resolve';
import { SquadMember, validateSquad } from './validate-squad';

const m = (id: string, pos: Position, slot: 'STARTER' | 'SUBSTITUTE' = 'STARTER', extra: Partial<SquadMember> = {}): SquadMember => ({
  playerId: id, slot, assignedPosition: pos, primaryPosition: pos, eligible: true, ...extra,
});
const codes = (v: ReturnType<typeof validateSquad>) => v.map((x) => x.code);
const fiveStrikers = ['a', 'b', 'c', 'd', 'e'].map((i) => m(i, 'ST'));

describe('squad validation', () => {
  it('allows any 5 players by default (five strikers is legal)', () => {
    expect(validateSquad(fiveStrikers, DEFAULT_RULE_CONFIG, { requireComplete: true })).toEqual([]);
  });

  it('rejects five strikers when GK and DEF minimums are enabled', () => {
    const rules = resolveRuleConfig(DEFAULT_RULE_CONFIG, {
      formation: { positionConstraints: { enabled: true, starters: { GK: { min: 1 }, DEF: { min: 1 } } } },
    });
    expect(codes(validateSquad(fiveStrikers, rules, { requireComplete: true }))).toEqual(['POSITION_MIN_UNSATISFIED', 'POSITION_MIN_UNSATISFIED']);
  });

  it('partial squads must stay completable', () => {
    const rules = resolveRuleConfig(DEFAULT_RULE_CONFIG, {
      formation: { positionConstraints: { enabled: true, starters: { GK: { min: 1 }, DEF: { min: 1 } } } },
    });
    const four = ['a', 'b', 'c', 'd'].map((i) => m(i, 'ST')); // 1 slot left, 2 needed
    expect(codes(validateSquad(four, rules))).toContain('POSITION_MIN_UNREACHABLE');
    expect(validateSquad(four.slice(0, 3), rules)).toEqual([]); // 2 slots left, 2 needed
  });

  it('enforces position maximums', () => {
    const rules = resolveRuleConfig(DEFAULT_RULE_CONFIG, { formation: { positionConstraints: { enabled: true, starters: { ST: { max: 2 } } } } });
    expect(codes(validateSquad(fiveStrikers, rules))).toContain('POSITION_MAX_EXCEEDED');
  });

  it('rejects duplicates, ineligible players, bad position assignment', () => {
    const v = validateSquad(
      [m('a', 'ST'), m('a', 'ST'), m('b', 'GK', 'STARTER', { eligible: false }), m('c', 'DEF', 'STARTER', { assignedPosition: 'ST' })],
      DEFAULT_RULE_CONFIG,
    );
    expect(codes(v)).toEqual(expect.arrayContaining(['DUPLICATE_PLAYER', 'PLAYER_NOT_ELIGIBLE', 'INVALID_ASSIGNED_POSITION']));
  });

  it('allows a secondary position assignment', () => {
    const p = m('a', 'MID', 'STARTER', { primaryPosition: 'DEF', secondaryPosition: 'MID' });
    expect(validateSquad([p], DEFAULT_RULE_CONFIG)).toEqual([]);
  });

  it('caps starters at 5 and substitutes at 1; the sub is not a sixth starter', () => {
    const six = [...fiveStrikers, m('f', 'ST')];
    expect(codes(validateSquad(six, DEFAULT_RULE_CONFIG))).toContain('TOO_MANY_STARTERS');
    const twoSubs = [...fiveStrikers, m('f', 'GK', 'SUBSTITUTE'), m('g', 'GK', 'SUBSTITUTE')];
    expect(codes(validateSquad(twoSubs, DEFAULT_RULE_CONFIG))).toContain('TOO_MANY_SUBSTITUTES');
    expect(validateSquad([...fiveStrikers, m('f', 'GK', 'SUBSTITUTE')], DEFAULT_RULE_CONFIG, { requireComplete: true })).toEqual([]);
  });

  it('requires exactly 5 starters when finalizing', () => {
    expect(codes(validateSquad(fiveStrikers.slice(0, 4), DEFAULT_RULE_CONFIG, { requireComplete: true }))).toContain('INCOMPLETE_STARTERS');
  });
});
