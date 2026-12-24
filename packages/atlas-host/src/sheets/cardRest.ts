/** What the moves of a rest (`restMoves.ts`) do to a hero, by the tracks of their card: the GM's side settles by it, and the page says it on each button. Pure. */
import { gained, keptOf, PLAY_LIMITS, trackFor, type CardPlay, type CardState, type CardTrack } from './cardPlay';
import { moveName, type CardRest, type RestKind, type RestMove } from './restMoves';

const CLEARS = { wounds: 'hp', stress: 'stress', armor: 'armor' } as const;
type Clearing = keyof typeof CLEARS;
const isClearing = (move: RestMove): move is Clearing => Object.hasOwn(CLEARS, move);
const WORDS: Readonly<Record<Clearing, readonly [string, string]>> = { wounds: ['Hit Point', 'Hit Points'], stress: ['Stress', 'Stress'], armor: ['Armor Slot', 'Armor Slots'] };

/** Whether the hero of a card can rest from it: one with Hope and Fear, whose wounds and Stress it counts. */
export const canRest = (play: Pick<CardPlay, 'duality' | 'tracks'>): boolean =>
  play.duality === true && (['hp', 'stress'] as const).every((of) => play.tracks.some((track) => track.of === of && !track.fixed));

/** The track that counts the short rests left until the next long one, where the card has it. */
export const restsTrack = (play: Pick<CardPlay, 'tracks'>): CardTrack | undefined =>
  play.tracks.find((track) => track.counts === 'down' && /\bshort rests?\b.*\b(?:remaining|left)\b/i.test(track.label));

/** How many short rests are left; null where the card does not count them. */
export function shortRestsLeft(play: CardPlay, state: CardState | undefined): number | null {
  const track = restsTrack(play);
  return track ? keptOf(track, state) : null;
}

/** The dice of a short rest's move: a d4 and the hero's tier. Null for a move that rolls none. */
export const moveDice = (play: CardPlay, move: RestMove, rest: RestKind): string | null =>
  (rest === 'short' && isClearing(move) ? `1d4+${Math.max(1, play.tier ?? 1)}` : null);

/** What the tracks hold after a move: `rolled` cleared on a short rest, everything on a long one; a Hope, or two together with others. */
export function moveMarks(play: CardPlay, state: CardState | undefined, move: RestMove, rest: RestKind, how: { rolled?: number; together?: boolean }): Record<string, number> {
  const track = isClearing(move) ? trackFor(play, CLEARS[move]) : move === 'prepare' ? trackFor(play, 'hope') : undefined;
  if (!track) return {};
  const amount = move === 'prepare' ? (how.together ? 2 : 1) : rest === 'long' ? PLAY_LIMITS.number : how.rolled ?? 0;
  return { [track.key]: gained(track, state, amount) };
}

/** What a move does, in words: "Clears 1d4+2 Hit Points (3 marked)". */
export function moveDoes(play: CardPlay, state: CardState | undefined, move: RestMove, rest: RestKind): string {
  if (move === 'prepare') return 'A Hope, or 2 together with others';
  if (move === 'project') return 'Tell your GM what you work on';
  const track = isClearing(move) ? trackFor(play, CLEARS[move]) : undefined;
  if (!isClearing(move) || !track) return 'Not counted on this sheet';
  const marked = Math.abs(keptOf(track, state) - gained(track, state, PLAY_LIMITS.number));
  const dice = moveDice(play, move, rest);
  return `Clears ${dice ? `${dice} ${WORDS[move][1]}` : `all ${WORDS[move][1]}`} (${marked === 0 ? 'none' : marked} marked)`;
}

/** The moves of a rest that are still to be done, with their places. */
export const movesLeft = (rest: CardRest): Array<{ at: number; move: RestMove; name: string }> =>
  rest.moves.flatMap((move, at) => (rest.done?.includes(at) ? [] : [{ at, move, name: moveName(move, rest.rest) }]));
