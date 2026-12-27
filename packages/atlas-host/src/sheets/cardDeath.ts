/** What the death moves (`deathMoves.ts`) do to a hero, by the tracks of their card: the GM's side settles by it, and the page asks by it. Pure. */
import { gained, keptOf, payable, PLAY_LIMITS, trackFor, type CardPlay, type CardState } from './cardPlay';

/** Whether the hero of a card makes death moves from it: one with Hope and Fear, whose Hit Points it counts. */
export const canDie = (play: Pick<CardPlay, 'duality' | 'tracks'>): boolean => play.duality === true && play.tracks.some((track) => track.of === 'hp' && !track.fixed && track.max > 0);

/** Every Hit Point is marked. */
export function atDeathsDoor(play: CardPlay, state: CardState | undefined): boolean {
  const hp = play.deaths ? trackFor(play, 'hp') : undefined;
  return hp !== undefined && payable(hp, state) === 0;
}

/** How many Hit Points and how much Stress are marked: the most there is to clear of each. */
export function markedOf(play: CardPlay, state: CardState | undefined): { hp: number; stress: number } {
  const marked = (of: 'hp' | 'stress'): number => {
    const track = trackFor(play, of);
    return track ? Math.abs(keptOf(track, state) - gained(track, state, PLAY_LIMITS.number)) : 0;
  };
  return { hp: marked('hp'), stress: marked('stress') };
}

/** What the tracks hold once so much of each is cleared. */
export function clearedMarks(play: CardPlay, state: CardState | undefined, { hp, stress }: { hp: number; stress: number }): Record<string, number> {
  const [wounds, strain] = [trackFor(play, 'hp'), trackFor(play, 'stress')];
  return { ...(wounds && hp > 0 ? { [wounds.key]: gained(wounds, state, hp) } : {}), ...(strain && stress > 0 ? { [strain.key]: gained(strain, state, stress) } : {}) };
}

/** How `left` is divided where there is nothing to choose: all of it fits, or only one of the two is marked. Null where the player chooses. */
export function onlyWay(play: CardPlay, state: CardState | undefined, left: number): { hp: number; stress: number } | null {
  const marked = markedOf(play, state);
  if (marked.hp + marked.stress <= left) return marked;
  if (marked.stress === 0) return { hp: Math.min(left, marked.hp), stress: 0 };
  return null;
}
