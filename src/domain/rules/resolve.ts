import { createHash } from 'crypto';
import { ZodIssue } from 'zod';
import { BP } from '../common';
import { DomainError } from '../errors';
import { RuleConfig, RuleOverride, RuleOverrideInput, ruleConfigSchema, ruleOverrideSchema } from './schema';

export class RuleConfigValidationError extends DomainError {
  constructor(stage: 'override' | 'resolved', issues: ZodIssue[]) {
    super(
      'RULE_CONFIG_INVALID',
      `Invalid ${stage} rule configuration: ${issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`,
      422,
      issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Objects merge recursively; arrays and scalars are REPLACED by the override. */
export function deepMerge<T>(base: T, override: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(override)) return (override === undefined ? base : override) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (v === undefined) continue;
    out[k] = k in base ? deepMerge((base as Record<string, unknown>)[k], v) : v;
  }
  return out as T;
}

const CAPTAIN_MULTIPLIER_PAIRS = [
  ['captainMultiplier', 'captainMultiplierBp'],
  ['selfCaptainMultiplier', 'selfCaptainMultiplierBp'],
  ['tripleCaptainMultiplier', 'tripleCaptainMultiplierBp'],
] as const;

/** Converts plain multipliers (`2` = x2) to canonical integer basis points (`20000`). */
function normalizeOverride(input: RuleOverrideInput): RuleOverride {
  const { captain, ...rest } = input;
  if (!captain) return rest as RuleOverride;

  const normalized: Record<string, unknown> = { ...captain };
  for (const [plain, bp] of CAPTAIN_MULTIPLIER_PAIRS) {
    const value = normalized[plain];
    if (typeof value === 'number') {
      normalized[bp] = Math.round(value * BP);
      delete normalized[plain];
    }
  }
  const hasKeys = Object.keys(normalized).length > 0;
  return (hasKeys ? { ...rest, captain: normalized } : rest) as RuleOverride;
}

export function validateOverride(override: unknown): RuleOverride {
  const r = ruleOverrideSchema.safeParse(override ?? {});
  if (!r.success) throw new RuleConfigValidationError('override', r.error.issues);
  return normalizeOverride(r.data);
}

export function validateRuleConfig(config: unknown): RuleConfig {
  const r = ruleConfigSchema.safeParse(config);
  if (!r.success) throw new RuleConfigValidationError('resolved', r.error.issues);
  return r.data;
}

/**
 * Deterministic: global defaults -> validated league override -> validated
 * complete result. Pure; same inputs always yield an equal config.
 */
export function resolveRuleConfig(globalConfig: RuleConfig, override?: unknown): RuleConfig {
  const validOverride = validateOverride(override);
  return validateRuleConfig(deepMerge(globalConfig, validOverride));
}

export function canonicalize(value: unknown): string {
  const walk = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(walk)
      : isPlainObject(v)
        ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, walk(v[k])]))
        : v;
  return JSON.stringify(walk(value));
}

/** Stable, key-order-independent hash stored beside each immutable snapshot. */
export function snapshotHash(config: RuleConfig): string {
  return createHash('sha256').update(canonicalize(config)).digest('hex');
}
