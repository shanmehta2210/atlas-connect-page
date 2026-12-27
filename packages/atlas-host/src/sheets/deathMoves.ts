/**
 * What a Daggerheart hero does as their last Hit Point is marked: one of three moves, picked by the player on their
 * sheet. What a move does to the hero is worked out in `cardDeath.ts`. Pure.
 */
export const DEATH_MOVES = ['blaze', 'avoid', 'risk'] as const;
export type DeathMove = typeof DEATH_MOVES[number];

export const deathMoveName = (move: DeathMove): string => ({ blaze: 'Blaze of Glory', avoid: 'Avoid Death', risk: 'Risk It All' })[move];

/** A hero whose Hit Points are all marked: nothing yet, or the move they made and what the dice said. */
export interface CardDeath {
  move?: DeathMove;
  hope?: number;
  fear?: number;
}

/** What a player asks of it (`sheet-play`). What a move clears, or leaves behind, the table settles itself. */
export interface DeathPlay { kind: 'death'; do: DeathMove }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDie = (value: unknown): boolean => value === undefined || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12);
const isMove = (value: unknown): value is DeathMove => (DEATH_MOVES as readonly unknown[]).includes(value);

export const isDeathPlay = (value: unknown): value is DeathPlay => isObject(value) && value.kind === 'death' && isMove(value.do);

export const isCardDeath = (value: unknown): value is CardDeath => isObject(value) && (value.move === undefined || isMove(value.move)) && isDie(value.hope) && isDie(value.fear);
