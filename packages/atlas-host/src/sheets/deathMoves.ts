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
  /** Whether they keep a scar; absent where the card does not say their level. */
  scar?: boolean;
  /** Hit Points and Stress they may still clear, divided as they like. */
  left?: number;
}

/** What a player asks of it (`sheet-play`): a move, or how they divide what they clear. */
export type DeathPlay = { kind: 'death'; do: DeathMove } | { kind: 'death'; do: 'clear'; hp: number; stress: number };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDie = (value: unknown): boolean => value === undefined || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12);
const isCount = (value: unknown): boolean => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 12;
const isMove = (value: unknown): value is DeathMove => (DEATH_MOVES as readonly unknown[]).includes(value);

export const isDeathPlay = (value: unknown): value is DeathPlay => isObject(value) && value.kind === 'death' && (isMove(value.do) || (value.do === 'clear' && isCount(value.hp) && isCount(value.stress)));

export const isCardDeath = (value: unknown): value is CardDeath => isObject(value) && (value.move === undefined || isMove(value.move)) && isDie(value.hope) && isDie(value.fear)
  && (value.scar === undefined || typeof value.scar === 'boolean') && (value.left === undefined || isCount(value.left));
