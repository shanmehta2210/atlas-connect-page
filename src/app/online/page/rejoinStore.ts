/**
 * Whom this tab is at the table of a GM's session, kept while they are in it: a page loaded again (a phone drops the
 * pages of tabs in the background, Reconnect loads it anew) joins again by itself, without the name to be entered.
 * For this tab and this session only; gone once the session ends or the GM sends the player out. Storage can throw.
 */
import { normalizePlayerName } from '../protocol';

export const REJOIN_KEY = 'atlas-vtt-connect:rejoin';
type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function keepRejoin(storage: () => Kept, hostId: string, name: string): void {
  try {
    storage().setItem(REJOIN_KEY, JSON.stringify([hostId, name]));
  } catch { /* A private window: the player enters their name again. */ }
}

export function dropRejoin(storage: () => Kept): void {
  try {
    storage().removeItem(REJOIN_KEY);
  } catch { /* Nothing was kept there either. */ }
}

/** The name to join the session of `hostId` under at once, taken out: a page that fails while joining does not try for ever. */
export function takeRejoin(storage: () => Kept, hostId: string): string | null {
  try {
    const kept: unknown = JSON.parse(storage().getItem(REJOIN_KEY) ?? 'null');
    storage().removeItem(REJOIN_KEY);
    return Array.isArray(kept) && kept[0] === hostId ? normalizePlayerName(kept[1]) : null;
  } catch {
    return null;
  }
}
