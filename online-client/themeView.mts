// online-client/themeView.mts
/**
 * "Colours" in the join page's menu: a tile per theme, drawn in that theme's own colours. The theme stands on the page's
 * root (`data-theme`, whose colours are in the style) and whether it is a dark one on its body, as Obsidian says it: the
 * map's marks and the stat block cards read that. "Device" follows the system, also when it changes.
 */
import { PAGE_THEMES, type PageTheme } from '../src/app/online/page/themeStore';
import { retheme } from './cardView.mts';

const THEMES_LABEL = 'Colours';

export class ThemeView {
  private readonly tiles = new Map<PageTheme, HTMLButtonElement>();
  private readonly system: MediaQueryList | null;

  constructor(root: HTMLElement, private theme: PageTheme, private readonly onChange: (theme: PageTheme) => void) {
    const doc = root.ownerDocument;
    this.system = doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
    const label = doc.createElement('span');
    label.className = 'dice-display-label';
    label.id = 'theme-label';
    label.textContent = THEMES_LABEL;
    const group = doc.createElement('div');
    group.className = 'themes';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-labelledby', label.id);
    for (const { value, label: name } of PAGE_THEMES) {
      const tile = doc.createElement('button');
      tile.type = 'button';
      tile.className = 'theme';
      tile.dataset.theme = value;
      tile.textContent = name;
      tile.addEventListener('click', () => {
        if (value === this.theme) return;
        this.theme = value;
        this.show();
        this.onChange(value);
      });
      this.tiles.set(value, tile);
      group.append(tile);
    }
    root.replaceChildren(label, group);
    this.system?.addEventListener('change', () => this.show());
    this.show();
  }

  private show(): void {
    const doc = this.tiles.get(this.theme)!.ownerDocument;
    for (const [value, tile] of this.tiles) tile.setAttribute('aria-pressed', String(value === this.theme));
    if (this.theme === 'device') delete doc.documentElement.dataset.theme;
    else doc.documentElement.dataset.theme = this.theme;
    const dark = PAGE_THEMES.find(({ value }) => value === this.theme)?.dark ?? this.system?.matches ?? false;
    doc.body.classList.toggle('theme-dark', dark);
    doc.body.classList.toggle('theme-light', !dark);
    retheme(doc, dark);
  }
}
