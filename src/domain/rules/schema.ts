import { z } from 'zod';
import { CARD_TYPES, POSITIONS, STARTERS_PER_SIDE } from '../common';

const reward = z.number().int().min(0); // centipoints, >= 0
const penalty = z.number().int().max(0); // centipoints, <= 0
/** Plain multiplier as people write it: 2 = x2, 1.5 = x1.5, 0.5 = x0.5. */
const multiplier = z.number().finite().nonnegative();
const perPosition = <T extends z.ZodTypeAny>(s: T) =>
  z.object({ GK: s, DEF: s, MID: s, ST: s }).strict();
const cardType = z.enum(CARD_TYPES);
const minutes = z.number().int().min(0);

/**
 * Base shape has NO cross-field refinements so `.deepPartial()` can derive the
 * override schema from it. All cross-field rules live in `ruleConfigSchema`.
 */
export const ruleConfigBaseSchema = z
  .object({
    budget: z
      .object({ initialBudgetUnits: z.number().int().positive() })
      .strict(),
    formation: z
      .object({
        startersCount: z.literal(STARTERS_PER_SIDE),
        maxSubstitutes: z.number().int().min(0).max(1),
        positionConstraints: z
          .object({
            enabled: z.boolean(),
            /** Applies to the 5 starters only; the substitute is unconstrained. */
            starters: perPosition(
              z.object({ min: z.number().int().min(0).max(5), max: z.number().int().min(0).max(5) }).strict(),
            ),
          })
          .strict(),
      })
      .strict(),
    transfers: z
      .object({
        freeTransfersPerGameweek: z.number().int().min(0),
        extraTransferPenaltyPoints: z.number().int().min(0),
        sellPricePolicy: z.enum(['CURRENT_MARKET_PRICE']),
      })
      .strict(),
    captain: z
      .object({
        captainMultiplierBp: z.number().int().nonnegative(),
        /** Self-captain: manager captains their OWN real-player identity. Replaces the normal bonus. */
        selfCaptainMultiplierBp: z.number().int().nonnegative(),
        tripleCaptainMultiplierBp: z.number().int().nonnegative(),
        /** STACK: self x triple (penalty preserved). NO_EFFECT: card does nothing for a self-captain. */
        tripleCaptainWithSelfCaptain: z.enum(['STACK', 'NO_EFFECT']),
      })
      .strict(),
    scoring: z
      .object({
        appearance: reward,
        substituteAppearance: reward,
        goal: perPosition(reward),
        assist: reward,
        cleanSheet: perPosition(reward),
        save: reward,
        penaltySaved: reward,
        goalConceded: perPosition(penalty), // per goal conceded
        defensiveContribution: reward,
        yellowCard: penalty,
        redCard: penalty,
        ownGoal: penalty,
      })
      .strict(),
    cards: z
      .object({
        enabled: z
          .object({
            TRIPLE_CAPTAIN: z.boolean(),
            WILDCARD: z.boolean(),
            FREE_HIT: z.boolean(),
            BENCH_BOOST: z.boolean(),
          })
          .strict(),
        maxActivePerGameweek: z.number().int().min(0).max(CARD_TYPES.length),
        incompatiblePairs: z.array(z.tuple([cardType, cardType])),
      })
      .strict(),
    market: z
      .object({
        updateIntervalDays: z.number().int().min(1),
        priceAdjustmentBp: z.number().int().min(0),
        maxSingleAdjustmentBp: z.number().int().min(0),
        minPriceUnits: z.number().int().positive(),
        maxPriceUnits: z.number().int().positive(),
        /** Avg base points per match in the period: >= upper => rise, <= lower => fall. */
        upperThresholdCentipoints: z.number().int(),
        lowerThresholdCentipoints: z.number().int(),
      })
      .strict(),
    deadlines: z
      .object({
        /** Minutes before the gameweek's first match. Smaller = closes later. */
        transferLockMinutesBeforeFirstMatch: minutes,
        captainLockMinutesBeforeFirstMatch: minutes,
        cardActivationLockMinutesBeforeFirstMatch: minutes,
      })
      .strict(),
  })
  .strict();

export const ruleConfigSchema = ruleConfigBaseSchema.superRefine((c, ctx) => {
  const bad = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });

  // --- positional constraints must be satisfiable by exactly 5 starters ---
  const pc = c.formation.positionConstraints.starters;
  let sumMin = 0;
  let sumMax = 0;
  for (const p of POSITIONS) {
    const { min, max } = pc[p];
    if (min > max) bad(['formation', 'positionConstraints', 'starters', p], `${p}: min (${min}) > max (${max})`);
    sumMin += min;
    sumMax += max;
  }
  if (sumMin > c.formation.startersCount)
    bad(['formation', 'positionConstraints', 'starters'], `required minimums sum to ${sumMin}, more than ${c.formation.startersCount} starters`);
  if (sumMax < c.formation.startersCount)
    bad(['formation', 'positionConstraints', 'starters'], `maximums sum to ${sumMax}, too few to fill ${c.formation.startersCount} starters`);

  // --- cards ---
  const seen = new Set<string>();
  c.cards.incompatiblePairs.forEach(([a, b], i) => {
    if (a === b) bad(['cards', 'incompatiblePairs', i], `card ${a} cannot be incompatible with itself`);
    const key = [a, b].sort().join('|');
    if (seen.has(key)) bad(['cards', 'incompatiblePairs', i], `duplicate incompatible pair ${key}`);
    seen.add(key);
  });

  // --- market bounds ---
  if (c.market.minPriceUnits >= c.market.maxPriceUnits)
    bad(['market', 'minPriceUnits'], 'minPriceUnits must be < maxPriceUnits');
  if (c.market.lowerThresholdCentipoints >= c.market.upperThresholdCentipoints)
    bad(['market', 'lowerThresholdCentipoints'], 'lower threshold must be < upper threshold');
  if (c.market.minPriceUnits * c.formation.startersCount > c.budget.initialBudgetUnits)
    bad(['budget', 'initialBudgetUnits'], 'budget cannot afford a full squad of minimum-priced players');

  // --- deadlines: captain/card changes may not close earlier than the market ---
  const d = c.deadlines;
  if (d.captainLockMinutesBeforeFirstMatch > d.transferLockMinutesBeforeFirstMatch)
    bad(['deadlines', 'captainLockMinutesBeforeFirstMatch'], 'captain lock may not close before the transfer lock');
  if (d.cardActivationLockMinutesBeforeFirstMatch > d.transferLockMinutesBeforeFirstMatch)
    bad(['deadlines', 'cardActivationLockMinutesBeforeFirstMatch'], 'card lock may not close before the transfer lock');
});

export type RuleConfig = z.infer<typeof ruleConfigSchema>;

/** Canonical override shape: multipliers are always basis points here. */
const ruleOverrideBaseSchema = ruleConfigBaseSchema.deepPartial();
export type RuleOverride = z.infer<typeof ruleOverrideBaseSchema>;

/**
 * Accepted override shape. Captain multipliers may be written either as a plain multiplier
 * (`captainMultiplier: 2`) or as basis points (`captainMultiplierBp: 20000`). The resolver
 * normalises both to integer basis points before merging.
 */
const captainOverrideSchema = z
  .object({
    captainMultiplierBp: z.number().int().nonnegative().optional(),
    selfCaptainMultiplierBp: z.number().int().nonnegative().optional(),
    tripleCaptainMultiplierBp: z.number().int().nonnegative().optional(),
    captainMultiplier: multiplier.optional(),
    selfCaptainMultiplier: multiplier.optional(),
    tripleCaptainMultiplier: multiplier.optional(),
    tripleCaptainWithSelfCaptain: z.enum(['STACK', 'NO_EFFECT']).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const pairs = [
      ['captainMultiplier', 'captainMultiplierBp'],
      ['selfCaptainMultiplier', 'selfCaptainMultiplierBp'],
      ['tripleCaptainMultiplier', 'tripleCaptainMultiplierBp'],
    ] as const;
    for (const [plain, bp] of pairs)
      if (v[plain] !== undefined && v[bp] !== undefined)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [plain],
          message: `provide either ${plain} (e.g. 2) or ${bp} (e.g. 20000), not both`,
        });
  });

export const ruleOverrideSchema = ruleOverrideBaseSchema.extend({ captain: captainOverrideSchema.optional() });
export type RuleOverrideInput = z.infer<typeof ruleOverrideSchema>;
