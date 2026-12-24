/** The player's dice colours (`diceLook.ts`), kept in the browser. Storage can throw or hold anything: only colours are taken. Shared with the web page. */
import { readDiceLook, type DiceLook } from '../diceLook';
import { pageKey } from './pageStorage';

export const DICE_LOOK_KEY = pageKey('dice-look');

export function loadDiceLook(storage: () => Pick<Storage, 'getItem'>): DiceLook {
  try {
    return readDiceLook(JSON.parse(storage().getItem(DICE_LOOK_KEY) ?? 'null')) ?? {};
  } catch {
    return {};
  }
}

export function saveDiceLook(look: DiceLook, storage: () => Pick<Storage, 'setItem'>): void {
  try {
    storage().setItem(DICE_LOOK_KEY, JSON.stringify(look));
  } catch {
    // The choice still applies to this visit.
  }
}
