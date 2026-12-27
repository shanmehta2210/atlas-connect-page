/**
 * What stands in the sheet's bar while every Hit Point of a hero is marked: the death move still to be made, or the name
 * of the one they made. What it means is the table's to tell. Pure; shared with the web page.
 */
import { deathMoveName } from '../../../../packages/atlas-host/src/sheets/deathMoves';
import type { CardState } from '../../../../packages/atlas-host/src/sheets/cardPlay';
import type { RollOffer } from './rollOffers';

const PREFIX = 'death/';
export const isDeathOffer = (id: string): boolean => id.startsWith(PREFIX);

export function deathOffers({ death }: CardState): RollOffer[] {
  if (!death) return [];
  const { move } = death;
  if (!move) return [{ id: `${PREFIX}choose`, label: 'Death move', text: '', buttons: [{ text: 'Choose', does: { kind: 'death' } }] }];
  // After Risk It All the player marks what it cleared; the dice are in the log.
  return move === 'risk' ? [] : [{ id: `${PREFIX}${move}`, label: deathMoveName(move), text: '', buttons: [] }];
}
