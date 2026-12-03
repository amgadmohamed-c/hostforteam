import { UNITS_PER_CREDIT } from '../common';
import { RuleConfig } from './schema';

/**
 * Global defaults, version 1. Point values are PROPOSALS pending product
 * sign-off (see docs/ARCHITECTURE.md "Unresolved decisions"). In production
 * these are seeded into GlobalRuleConfiguration, not read from code.
 * Points are centipoints (100 = 1 point).
 */
export const DEFAULT_RULE_CONFIG: RuleConfig = {
  budget: { initialBudgetUnits: 100 * UNITS_PER_CREDIT },
  formation: {
    startersCount: 5,
    maxSubstitutes: 1,
    positionConstraints: {
      enabled: false,
      starters: {
        GK: { min: 0, max: 5 },
        DEF: { min: 0, max: 5 },
        MID: { min: 0, max: 5 },
        ST: { min: 0, max: 5 },
      },
    },
  },
  transfers: { freeTransfersPerGameweek: 1, extraTransferPenaltyPoints: 4, sellPricePolicy: 'CURRENT_MARKET_PRICE' },
  captain: {
    captainMultiplierBp: 20_000,
    selfCaptainMultiplierBp: 5_000,
    tripleCaptainMultiplierBp: 30_000,
    tripleCaptainWithSelfCaptain: 'STACK',
  },
  scoring: {
    appearance: 100,
    substituteAppearance: 50,
    goal: { GK: 600, DEF: 500, MID: 400, ST: 300 },
    assist: 300,
    cleanSheet: { GK: 400, DEF: 300, MID: 100, ST: 0 },
    save: 50,
    penaltySaved: 500,
    goalConceded: { GK: -100, DEF: -100, MID: 0, ST: 0 },
    defensiveContribution: 100,
    yellowCard: -100,
    redCard: -300,
    ownGoal: -200,
  },
  cards: {
    enabled: { TRIPLE_CAPTAIN: true, WILDCARD: true, FREE_HIT: true, BENCH_BOOST: true },
    maxActivePerGameweek: 1,
    incompatiblePairs: [],
  },
  market: {
    updateIntervalDays: 14,
    priceAdjustmentBp: 300,
    maxSingleAdjustmentBp: 500,
    minPriceUnits: 10 * UNITS_PER_CREDIT,
    maxPriceUnits: 40 * UNITS_PER_CREDIT,
    upperThresholdCentipoints: 600,
    lowerThresholdCentipoints: 200,
  },
  deadlines: {
    transferLockMinutesBeforeFirstMatch: 60,
    captainLockMinutesBeforeFirstMatch: 60,
    cardActivationLockMinutesBeforeFirstMatch: 60,
  },
};
