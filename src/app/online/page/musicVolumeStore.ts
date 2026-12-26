/** How loud the player wants the GM's music, 0 to 100, kept in the browser for the next visit. Storage can throw, or hold anything. */
import { pageKey, readKept } from './pageStorage';

export const DEFAULT_MUSIC_VOLUME = 60;
const KEY = pageKey('music-volume');

export function loadMusicVolume(storage: () => Pick<Storage, 'getItem' | 'setItem'>): number {
  try {
    const kept = readKept(storage(), 'music-volume');
    const volume = kept === null || kept.trim() === '' ? NaN : Number(kept);
    return Number.isInteger(volume) && volume >= 0 && volume <= 100 ? volume : DEFAULT_MUSIC_VOLUME;
  } catch {
    return DEFAULT_MUSIC_VOLUME;
  }
}

export function saveMusicVolume(volume: number, storage: () => Pick<Storage, 'setItem'>): void {
  try {
    storage().setItem(KEY, String(volume));
  } catch {
    // The choice still applies to this visit.
  }
}
