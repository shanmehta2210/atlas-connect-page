/**
 * The stat block a token links, read as Atlas reads it (`linkedCreatures` in `packages/atlas-host/src/sheets`, shared
 * with Tabletop), and each note's card as Atlas draws it (`statblockCards.ts`), without what its template hides from
 * players: what players see where their page can show it.
 */
import type { App, EventRef } from 'obsidian';
import type { Character } from '@atlas-vtt/api-types';
import type { StatblockSource } from '../app/online/atlas/toolParts';
import { linkedCreatures, notePath } from '../../packages/atlas-host/src/sheets/linkedCreature';
import { gearOf, gearShape, noteGear, readBook, NO_BOOK, type GearBook } from './heroGear';
import { captureCard, cardKey, cardKeyParts, StatblockCards } from './statblockCards';

/** `bookPath`: a file of the vault that says what things are by their names (`GearBook`), where the GM keeps one. */
export function obsidianStatblocks(app: App, bookPath: string | null = null): StatblockSource {
  let book: GearBook = NO_BOOK;
  const listeners = new Set<() => void>();
  const notify = (): void => listeners.forEach((listener) => listener());
  const cards = new StatblockCards((key) => {
    const { notePath: path, art } = cardKeyParts(key);
    const template = linked.templated(path)?.template ?? null;
    const shape = gearShape(template);
    const note = shape ? app.metadataCache.getCache(path)?.frontmatter : undefined;
    return captureCard(app, path, art, template, shape && note ? (shown) => gearOf(note, shape, book, shown) : null);
  }, notify);
  const linked = linkedCreatures(app, {
    label: 'Atlas VTT Connect',
    onTemplatesRead: () => {
      cards.forget();
      notify();
    },
  });
  const readTheBook = async (): Promise<void> => {
    try {
      if (!bookPath || !await app.vault.adapter.exists(bookPath)) return;
      book = readBook(JSON.parse(await app.vault.adapter.read(bookPath)));
      cards.forget();
      notify();
    } catch (error) {
      console.warn(`[Atlas VTT Connect] ${bookPath} could not be read:`, error);
    }
  };
  void readTheBook();
  /** Set while a player's own change is on its way: they see it at once, not after the wait for typing. */
  let soonUntil = 0;
  return {
    async changeGear(token, change) {
      const path = typeof token.statblockPath === 'string' ? notePath(token.statblockPath) : '';
      const template = path ? linked.templated(path)?.template : null;
      if (!path || !template) return null;
      soonUntil = Date.now() + 4000;
      return noteGear(app, path, template, book, change);
    },
    read(token: Character): unknown {
      return linked.read(token);
    },
    card(token: Character) {
      const path = typeof token.statblockPath === 'string' ? notePath(token.statblockPath) : '';
      const imagePath = typeof token.imagePath === 'string' ? token.imagePath : '';
      const art = imagePath ? { imagePath, ringColor: typeof token.ringColor === 'string' ? token.ringColor : undefined, showRing: token.showRing } : null;
      if (!path) return null;
      // While its template is not read, or not found, nobody knows what it hides from players (Atlas 0.9's `players`): no card.
      const templated = linked.templated(path);
      if (templated && !templated.template) return null;
      return cards.get(cardKey(path, art));
    },
    onChange(listener: () => void): () => void {
      // Once a second at most: a note being typed in changes the cache on every keystroke.
      let timer: number | null = null;
      const changed = (): void => {
        if (timer !== null) return;
        timer = window.setTimeout(() => {
          timer = null;
          listener();
        }, Date.now() < soonUntil ? 30 : 1000);
      };
      listeners.add(changed);
      const stopTemplates = linked.watchTemplates();
      const refs: EventRef[] = [
        app.metadataCache.on('changed', (file) => {
          cards.forget(file.path);
          changed();
        }),
        ...['fantasy-statblocks:bestiary:resolved', 'fantasy-statblocks:bestiary:updated'].map((name) => app.workspace.on(name as never, (() => {
          cards.forget();
          changed();
        }) as never)),
      ];
      return () => {
        if (timer !== null) window.clearTimeout(timer);
        timer = null;
        listeners.delete(changed);
        stopTemplates();
        app.metadataCache.offref(refs[0]!);
        for (const ref of refs.slice(1)) app.workspace.offref(ref);
      };
    },
  };
}
