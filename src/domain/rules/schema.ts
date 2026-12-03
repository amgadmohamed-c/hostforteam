import { z } from 'zod';
import { CARD_TYPES, STARTERS_PER_SIDE } from '../common';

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

/**
 * Admin overrides are authoritative: we validate the SHAPE/TYPES (so the engine never gets
 * NaN, strings, missing fields or unknown keys) but do NOT impose cross-field policy such as
 * budget-vs-price affordability, threshold ordering, formation satisfiability or deadline order.
 * Admins own those product decisions.
 */
export const ruleConfigSchema = ruleConfigBaseSchema;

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
