export const POSITIONS = ['GK', 'DEF', 'MID', 'ST'] as const;
export type Position = (typeof POSITIONS)[number];

export const CARD_TYPES = ['TRIPLE_CAPTAIN', 'WILDCARD', 'FREE_HIT', 'BENCH_BOOST'] as const;
export type CardType = (typeof CARD_TYPES)[number];

/** 1 credit = 100 units. Virtual money is decimal units (admin player prices may be fractional). */
export const UNITS_PER_CREDIT = 100;
/** 1 point = 100 centipoints. All scoring math is integer centipoints. */
export const CENTIPOINTS_PER_POINT = 100;
/** Multipliers are integer basis points: 10000 = x1.0, 5000 = x0.5. */
export const BP = 10_000;

export const STARTERS_PER_SIDE = 5;
