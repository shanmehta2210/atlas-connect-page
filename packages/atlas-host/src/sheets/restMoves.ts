/**
 * A rest as a Daggerheart hero takes it: short or long, with two moves of the player's choice, the same one twice where
 * they like. The player asks for it on their sheet, the GM allows it, and each move is then done by a tap. What a move
 * does to the hero is worked out in `cardRest.ts`. Pure.
 */
export const REST_MOVES = ['wounds', 'stress', 'armor', 'prepare', 'project'] as const;
export type RestMove = typeof REST_MOVES[number];
export type RestKind = 'short' | 'long';
export const MOVES_A_REST = 2;

/** What a player asks of their hero's rest (`sheet-play`). */
export type RestPlay =
  /** For the GM to allow; one asked for before is replaced. */
  | { kind: 'rest'; do: 'ask'; rest: RestKind; moves: RestMove[] }
  /** Takes back what was asked. */
  | { kind: 'rest'; do: 'cancel' }
  /** Does the move at that place: for an ally where it says so, or together with others. */
  | { kind: 'rest'; do: 'move'; at: number; ally?: true; together?: true }
  /** Leaves it out. */
  | { kind: 'rest'; do: 'skip'; at: number };

/** The rest a hero is taking. */
export interface CardRest {
  rest: RestKind;
  moves: RestMove[];
  /** Whether the GM allowed it: the moves can be done. */
  granted?: true;
  /** The places of the moves that are done or left out. */
  done?: number[];
}

/** A project takes a long rest. */
export const movesOf = (rest: RestKind): RestMove[] => REST_MOVES.filter((move) => rest === 'long' || move !== 'project');

const NAMES: Readonly<Record<RestMove, Readonly<Record<RestKind, string>>>> = {
  wounds: { short: 'Tend to Wounds', long: 'Tend to All Wounds' },
  stress: { short: 'Clear Stress', long: 'Clear All Stress' },
  armor: { short: 'Repair Armor', long: 'Repair All Armor' },
  prepare: { short: 'Prepare', long: 'Prepare' },
  project: { short: 'Work on a Project', long: 'Work on a Project' },
};
export const moveName = (move: RestMove, rest: RestKind): string => NAMES[move][rest];
export const restName = (rest: RestKind): string => (rest === 'short' ? 'short rest' : 'long rest');

/** The moves in a line, one picked twice said so: "Clear Stress twice", "Prepare, Repair Armor". */
export function movesText(moves: readonly RestMove[], rest: RestKind): string {
  return [...new Set(moves)].map((move) => moveName(move, rest) + (moves.filter((other) => other === move).length > 1 ? ' twice' : '')).join(', ');
}

type Rec = Record<string, unknown>;
const isObject = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFlag = (value: unknown): boolean => value === undefined || value === true;
const isPlace = (value: unknown): boolean => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < MOVES_A_REST;
const isMoves = (moves: unknown, rest: unknown): boolean => (rest === 'short' || rest === 'long') && Array.isArray(moves) && moves.length === MOVES_A_REST
  && moves.every((move) => (movesOf(rest) as readonly unknown[]).includes(move));

export function isRestPlay(value: unknown): value is RestPlay {
  if (!isObject(value) || value.kind !== 'rest') return false;
  switch (value.do) {
    case 'ask': return isMoves(value.moves, value.rest);
    case 'cancel': return true;
    case 'move': return isPlace(value.at) && isFlag(value.ally) && isFlag(value.together);
    case 'skip': return isPlace(value.at);
    default: return false;
  }
}

export const isCardRest = (value: unknown): value is CardRest => isObject(value) && isMoves(value.moves, value.rest) && isFlag(value.granted)
  && (value.done === undefined || (Array.isArray(value.done) && value.done.length <= MOVES_A_REST && value.done.every(isPlace)));
