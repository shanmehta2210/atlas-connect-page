/**
 * The moves of a rest the GM allowed, as rows of the sheet's bar beside what a roll brings (`rollOffers.ts`): each waits
 * for the player's tap, whenever the table is ready for it, and says what it does. Pure; shared with the web page.
 */
import type { CardPlay, CardState } from '../../../../packages/atlas-host/src/sheets/cardPlay';
import { moveDice, moveDoes, movesLeft } from '../../../../packages/atlas-host/src/sheets/cardRest';
import type { RollOffer } from './rollOffers';

const PREFIX = 'rest/';
export const isRestOffer = (id: string): boolean => id.startsWith(PREFIX);
/** The place of an offer's move in its rest. */
export const placeOfOffer = (id: string): number => Number(id.slice(PREFIX.length));

export function restOffers(play: CardPlay, state: CardState): RollOffer[] {
  const { rest } = state;
  if (!rest?.granted) return [];
  return movesLeft(rest).map(({ at, move, name }): RollOffer => {
    const does = (text: string, how: { ally?: true; together?: true } = {}): RollOffer['buttons'][number] => ({ text, does: { kind: 'rest', at, ...how } });
    const dice = moveDice(play, move, rest.rest);
    const buttons = move === 'prepare' ? [does('Gain a Hope'), does('Together: 2 Hope', { together: true })]
      : move === 'project' ? [does('Done')]
        : [does(dice ? `Roll ${dice}` : 'Clear all'), ...(move === 'stress' ? [] : [does('For an ally', { ally: true })])];
    return { id: `${PREFIX}${at}`, label: name, text: moveDoes(play, state, move, rest.rest), buttons };
  });
}
