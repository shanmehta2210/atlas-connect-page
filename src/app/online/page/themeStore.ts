/**
 * The join page's colours: one of a few themes, or the device's own light or dark, kept in the browser so it is theirs
 * on the next visit. The colours themselves stand in the page's style (`:root[data-theme]`). Storage can throw
 * (private windows) or hold anything: only a known theme is taken.
 */
import { pageKey, readKept } from './pageStorage';

export const PAGE_THEMES = [
  { value: 'device', label: 'Device', dark: null },
  { value: 'light', label: 'Light', dark: false },
  { value: 'parchment', label: 'Parchment', dark: false },
  { value: 'dark', label: 'Dark', dark: true },
  { value: 'midnight', label: 'Midnight', dark: true },
  { value: 'ember', label: 'Ember', dark: true },
  { value: 'grove', label: 'Grove', dark: true },
] as const;
export type PageTheme = typeof PAGE_THEMES[number]['value'];

const THEME_KEY = pageKey('theme');

type Reader = () => Pick<Storage, 'getItem' | 'setItem'>;
type Writer = () => Pick<Storage, 'setItem'>;

const isTheme = (value: unknown): value is PageTheme => PAGE_THEMES.some((theme) => theme.value === value);

export function loadTheme(storage: Reader): PageTheme {
  try {
    const kept = readKept(storage(), 'theme');
    return isTheme(kept) ? kept : 'device';
  } catch {
    return 'device';
  }
}

export function saveTheme(theme: PageTheme, storage: Writer): void {
  try {
    storage().setItem(THEME_KEY, theme);
  } catch {
    // The choice still applies to this visit.
  }
}
