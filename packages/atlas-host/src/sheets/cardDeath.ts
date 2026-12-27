/** When the hero of a card makes a death move (`deathMoves.ts`), by the tracks of the card: the GM's side goes by it, and the page asks by it. Pure. */
import { payable, trackFor, type CardPlay, type CardState, type CardTrack } from './cardPlay';

/** Whether the hero of a card makes death moves from it: one with Hope and Fear, whose Hit Points it counts. */
export const canDie = (play: Pick<CardPlay, 'duality' | 'tracks'>): boolean => play.duality === true && play.tracks.some((track) => track.of === 'hp' && !track.fixed && track.max > 0);

/** Every Hit Point is marked. */
export function atDeathsDoor(play: CardPlay, state: CardState | undefined): boolean {
  const hp = play.deaths ? trackFor(play, 'hp') : undefined;
  return hp !== undefined && payable(hp, state) === 0;
}

/** Where the card marks the hero's Hit Points; null where it counts none. */
export function woundsOf(play: CardPlay | undefined): Pick<CardTrack, 'key' | 'max' | 'counts'> | null {
  const hp = play ? trackFor(play, 'hp') : undefined;
  return hp ? { key: hp.key, max: hp.max, counts: hp.counts } : null;
}

/** The hero goes out in a Blaze of Glory: what they do now critically succeeds, so their damage is that of a critical hit. */
export const blazes = (state: Pick<CardState, 'death'> | undefined): boolean => state?.death?.move === 'blaze';
