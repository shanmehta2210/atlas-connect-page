/**
 * What stands in the sheet's bar while every Hit Point of a hero is marked: the death move still to be made, what is
 * left to divide, or what the move they made means until they have a Hit Point again. Pure; shared with the web page.
 */
import { deathMoveName } from '../../../../packages/atlas-host/src/sheets/deathMoves';
import type { CardState } from '../../../../packages/atlas-host/src/sheets/cardPlay';
import type { RollOffer } from './rollOffers';

const PREFIX = 'death/';
export const isDeathOffer = (id: string): boolean => id.startsWith(PREFIX);

export function deathOffers({ death }: CardState): RollOffer[] {
  if (!death) return [];
  const row = (id: string, label: string, text: string, button?: string): RollOffer => ({ id: `${PREFIX}${id}`, label, text, buttons: button ? [{ text: button, does: { kind: 'death' } }] : [] });
  const { move, hope = 0, fear = 0 } = death;
  if (!move) return [row('choose', 'Your last Hit Point is marked', 'Make a death move.', 'Choose')];
  const name = deathMoveName(move);
  if (move === 'blaze') return [row('blaze', name, 'One last action, which critically succeeds.')];
  if (move === 'avoid') return [row('avoid', name, `Unconscious until an ally clears a Hit Point or the party finishes a long rest.${death.scar ? ' Cross out a Hope slot for the scar.' : ''}`)];
  if (death.left) return [row('clear', name, `Clear ${death.left} between Hit Points and Stress.`, 'Divide')];
  return hope < fear ? [row('dies', name, 'Your hero’s story ended here.')] : [];
}
