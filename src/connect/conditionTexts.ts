/**
 * What each condition does, in the GM's own words: a note of the vault named "Conditions", wherever it lies, with a heading per condition and a few sentences
 * under it. Atlas's own definitions have a name, a colour and a picture, but nothing to read. Players are sent the text of the conditions they see on tokens;
 * the GM reads all of them (`conditionsWindow.ts`). Links, bold and lists are taken off: pages show it as plain text.
 */
import { TFile, type App, type EventRef } from 'obsidian';
import type { ConditionDefinition } from '@atlas-vtt/api-types';

export const CONDITIONS_NOTE = 'Conditions';

export interface ConditionText {
  name: string;
  text: string;
}

const keyOf = (name: string): string => name.trim().toLowerCase();

/** The text of a note without what only Obsidian reads. */
function plain(line: string): string {
  return line
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/%%.*?%%/g, '')
    .replace(/(\*\*|__|==|~~|`)/g, '')
    .replace(/(^|[^\w*])\*([^*\s][^*]*)\*/g, '$1$2')
    .replace(/^\s*(?:[-*+]|>)\s+/, '')
    .trim();
}

/** The conditions of a note: each heading that has text under it, up to the next heading. */
export function readConditions(note: string): ConditionText[] {
  const found: ConditionText[] = [];
  let name: string | null = null;
  let lines: string[] = [];
  const close = (): void => {
    const text = lines.map(plain).filter((line) => line !== '').join('\n');
    // Under the note's own title stands what the note is for.
    if (name && text && keyOf(name) !== keyOf(CONDITIONS_NOTE)) found.push({ name, text });
    lines = [];
  };
  for (const line of note.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').split(/\r?\n/)) {
    const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
    if (!heading) {
      lines.push(line);
      continue;
    }
    close();
    name = plain(heading[1]!);
  }
  close();
  return found;
}

export class ConditionTexts {
  private texts = new Map<string, ConditionText>();
  private readonly listeners = new Set<() => void>();
  private readonly events: EventRef[];
  private reading = 0;

  constructor(private readonly app: Pick<App, 'vault' | 'metadataCache'>) {
    const { vault, metadataCache } = app;
    const touched = (file: { name?: string }): void => { if (file.name === `${CONDITIONS_NOTE}.md`) void this.read(); };
    this.events = [vault.on('modify', touched), vault.on('create', touched), vault.on('delete', touched), vault.on('rename', () => { void this.read(); })];
    // The vault's notes are only known once it is indexed, which may be after the plugin's start.
    this.events.push(metadataCache.on('resolved', () => { if (this.texts.size === 0) void this.read(); }));
    void this.read();
  }

  /** The note, or null where the vault has none. */
  note(): TFile | null {
    return this.app.metadataCache.getFirstLinkpathDest(CONDITIONS_NOTE, '');
  }

  all(): ConditionText[] {
    return [...this.texts.values()];
  }

  of(name: string): string | null {
    return this.texts.get(keyOf(name))?.text ?? null;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  dispose(): void {
    for (const event of this.events) this.app.vault.offref(event);
    this.app.metadataCache.offref(this.events.at(-1)!);
    this.listeners.clear();
  }

  private async read(): Promise<void> {
    const reading = ++this.reading;
    const note = this.note();
    const found = note ? readConditions(await this.app.vault.cachedRead(note)) : [];
    // A later change is being read already.
    if (reading !== this.reading) return;
    const before = JSON.stringify([...this.texts]);
    this.texts = new Map(found.map((each) => [keyOf(each.name), each]));
    if (JSON.stringify([...this.texts]) !== before) for (const listener of this.listeners) listener();
  }
}

/** A collection's conditions with what the note says of each. */
export function withConditionTexts(definitions: readonly ConditionDefinition[], texts: Pick<ConditionTexts, 'of'>): readonly ConditionDefinition[] {
  return definitions.map((definition) => {
    const text = typeof definition.name === 'string' ? texts.of(definition.name) : null;
    return text ? { ...definition, text } : definition;
  });
}
