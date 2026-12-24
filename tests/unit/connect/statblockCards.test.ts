import { describe, expect, it, vi } from 'vitest';
import { MarkdownRenderer, type App, type Component } from 'obsidian';
import { captureCard, cardKey, cardKeyParts, scopeSelector, StatblockCards } from '../../../src/connect/statblockCards';
import type { SheetCard } from '../../../packages/atlas-host/src/sheets/sheetCards';

const card = (name: string): SheetCard => ({ html: name, css: '', variables: {}, rolls: [] });

describe("drawing Atlas's cards for players", () => {
  it("names the wrappers that stand in for the GM's html and body", () => {
    expect(scopeSelector('body.theme-dark .atlas-sb-label')).toBe(':where([data-connect-body]).theme-dark .atlas-sb-label');
    expect(scopeSelector(':root')).toBe(':where([data-connect-html])');
    expect(scopeSelector('html body > .x, .tbody .bodyless')).toBe(':where([data-connect-html]) :where([data-connect-body]) > .x, .tbody .bodyless');
  });

  it('draws each note once, one at a time, and again when a change is heard while drawing', async () => {
    let finish: (() => void) | null = null;
    const draw = vi.fn((path: string) => new Promise<SheetCard | null>((resolve) => { finish = () => resolve(card(path)); }));
    const drawn = vi.fn();
    const cards = new StatblockCards(draw, drawn);
    expect(cards.get('A.md')).toBeUndefined();
    expect(cards.get('A.md')).toBeUndefined();
    expect(cards.get('B.md')).toBeUndefined();
    expect(draw).toHaveBeenCalledTimes(1);
    cards.forget('A.md');
    finish!();
    await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(2));
    // B is drawn, then A again: the change came while A was drawn.
    expect(draw.mock.calls.map(([path]) => path)).toEqual(['A.md', 'B.md']);
    finish!();
    await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(3));
    finish!();
    await vi.waitFor(() => expect(drawn).toHaveBeenCalledTimes(1));
    expect(cards.get('A.md')).toEqual(card('A.md'));
    expect(cards.get('B.md')).toEqual(card('B.md'));
    expect(draw).toHaveBeenCalledTimes(3);
  });

  it('keeps giving a card out of date until its new drawing is ready', async () => {
    let version = 1;
    const draw = vi.fn(async (path: string) => card(`${path} v${version}`));
    const cards = new StatblockCards(draw, () => undefined);
    cards.get('A.md');
    await vi.waitFor(() => expect(cards.get('A.md')).toEqual(card('A.md v1')));
    version = 2;
    cards.forget();
    expect(cards.get('A.md')).toEqual(card('A.md v1'));
    await vi.waitFor(() => expect(cards.get('A.md')).toEqual(card('A.md v2')));
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it("keeps a card per note and token art, and forgets a note's cards together", async () => {
    const red = cardKey('A.md', { imagePath: 'art/a.webp', ringColor: '#ff0000', showRing: true });
    const plain = cardKey('A.md', null);
    expect(cardKeyParts(red)).toEqual({ notePath: 'A.md', art: { imagePath: 'art/a.webp', ringColor: '#ff0000', showRing: true } });
    expect(cardKeyParts(cardKey('A.md', { imagePath: 'b.png', showRing: false }))).toEqual({ notePath: 'A.md', art: { imagePath: 'b.png', showRing: false } });
    expect(cardKeyParts(plain)).toEqual({ notePath: 'A.md', art: null });
    const draw = vi.fn(async (key: string) => card(key));
    const cards = new StatblockCards(draw, () => undefined);
    cards.get(red);
    cards.get(plain);
    cards.get(cardKey('AB.md', null));
    await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(3));
    cards.forget('A.md');
    cards.get(red);
    cards.get(plain);
    cards.get(cardKey('AB.md', null));
    await vi.waitFor(() => expect(draw).toHaveBeenCalledTimes(5));
    expect(draw.mock.calls.slice(3).map(([key]) => cardKeyParts(key).notePath)).toEqual(['A.md', 'A.md']);
  });
});

describe('drawing a card', () => {
  it("leaves Atlas's edit bar out of it, and gives it back before Atlas takes its drawing apart", async () => {
    const gone = vi.fn();
    const render = vi.spyOn(MarkdownRenderer, 'render').mockImplementation((_app: App, _markdown: string, element: HTMLElement, _path: string, component: Component) => {
      element.innerHTML = '<div class="atlas-statblock-fence"><div class="atlas-statblock"><h1>Anna</h1></div><div class="atlas-statblock-fence__bar">Edit statblock</div></div>';
      const fence = element.firstElementChild!;
      const [card, bar] = Array.from(fence.children) as [Element, Element];
      component.register(() => {
        fence.removeChild(bar);
        fence.removeChild(card);
        gone();
      });
      return Promise.resolve();
    });
    const app = { metadataCache: { getCache: () => null }, vault: { getAbstractFileByPath: () => null } } as unknown as App;
    const card = await captureCard(app, 'Anna.md', null);
    render.mockRestore();
    expect(card?.html).toContain('Anna');
    expect(card?.html).not.toContain('Edit statblock');
    expect(gone).toHaveBeenCalledOnce();
  });
});
