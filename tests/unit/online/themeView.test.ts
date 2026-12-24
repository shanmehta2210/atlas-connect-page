import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeView } from '../../../online-client/themeView.mts';
import { loadTheme, PAGE_THEMES, saveTheme, type PageTheme } from '../../../src/app/online/page/themeStore';

const memory = (start: Record<string, string> = {}) => {
  const kept = new Map(Object.entries(start));
  return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); }, kept };
};

describe('the page\'s kept colours', () => {
  it('come back as they were chosen', () => {
    const storage = memory();
    for (const { value } of PAGE_THEMES) {
      saveTheme(value, () => storage);
      expect(loadTheme(() => storage)).toBe(value);
    }
  });

  it('are the device\'s own with nothing kept, with nonsense kept, and with no storage', () => {
    expect(loadTheme(() => memory())).toBe('device');
    const storage = memory();
    saveTheme('constructor' as PageTheme, () => storage);
    expect(loadTheme(() => storage)).toBe('device');
    const none = (): never => { throw new Error('private window'); };
    expect(loadTheme(none)).toBe('device');
    expect(() => saveTheme('ember', none)).not.toThrow();
  });
});

describe('"Colours" in the menu', () => {
  let system: { matches: boolean; listeners: Array<() => void> };
  beforeEach(() => {
    document.body.className = '';
    delete document.documentElement.dataset.theme;
    system = { matches: false, listeners: [] };
    window.matchMedia = (() => ({ get matches() { return system.matches; }, addEventListener: (_type: string, cb: () => void) => system.listeners.push(cb) })) as unknown as typeof window.matchMedia;
  });
  const open = (theme: PageTheme) => {
    const root = document.createElement('div');
    const onChange = vi.fn();
    new ThemeView(root, theme, onChange);
    const tile = (value: PageTheme) => root.querySelector<HTMLButtonElement>(`button[data-theme="${value}"]`)!;
    return { root, onChange, tile };
  };

  it('has a tile per theme, and puts the chosen one on the page', () => {
    const w = open('device');
    expect([...w.root.querySelectorAll('button')].map((b) => b.textContent)).toEqual(PAGE_THEMES.map(({ label }) => label));
    w.tile('ember').click();
    expect(w.onChange).toHaveBeenCalledExactlyOnceWith('ember');
    expect(document.documentElement.dataset.theme).toBe('ember');
    expect(document.body.classList.contains('theme-dark')).toBe(true);
    expect(w.tile('ember').getAttribute('aria-pressed')).toBe('true');
    expect(w.tile('device').getAttribute('aria-pressed')).toBe('false');
    w.tile('ember').click();
    expect(w.onChange).toHaveBeenCalledTimes(1);
    w.tile('parchment').click();
    expect(document.body.classList.contains('theme-dark')).toBe(false);
    expect(document.body.classList.contains('theme-light')).toBe(true);
  });

  it('follows the device while that is the choice, and no longer after another', () => {
    const w = open('device');
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.body.classList.contains('theme-light')).toBe(true);
    system.matches = true;
    system.listeners.forEach((cb) => cb());
    expect(document.body.classList.contains('theme-dark')).toBe(true);
    w.tile('light').click();
    system.listeners.forEach((cb) => cb());
    expect(document.body.classList.contains('theme-dark')).toBe(false);
  });
});
