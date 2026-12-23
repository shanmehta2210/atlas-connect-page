/**
 * What a template says of the card Atlas draws with it, for the copy a player gets (`cardPlays.ts` on the GM's side):
 * the parts that show a field hidden from players, which are taken off it, and the fields whose value a token keeps,
 * which a player marks on it. Atlas's card shows every field, so what is hidden is found by the template: any part that
 * names a hidden field goes, by its field, a pattern ("{level}") or another field made from it.
 */
import { fieldsOf, playerAccess, type PlayerAccess } from './templateSheets';

type Rec = Record<string, unknown>;
const isObject = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

/** How deep sections, rows and tabs nest before the rest is taken as hidden. */
const MAX_DEPTH = 12;

/** The parts of a card that show what players may not see. */
export interface HiddenParts {
  /** Blocks that go whole, by their id in the layout. */
  blocks: string[];
  /** Sections whose heading alone goes. */
  headings: string[];
  /** Fields whose number goes wherever the card shows it alone (a Metric's, the header's). */
  fields: string[];
}

/** Blocks holding others: each of those is looked at by itself. */
const CONTAINERS: ReadonlySet<unknown> = new Set(['section', 'tabs', 'row']);
/** What of a block or a field never shows a value: how it looks, and when it shows, which the GM's side works out. */
const SHOWS_NOTHING = new Set(['id', 'type', 'look', 'display', 'counts', 'align', 'orientation', 'separator', 'nameStyle', 'whenEmpty', 'showWhen', 'blocks', 'tracks', 'key', 'formerKeys', 'meaning', 'options', 'slotKeys']);
/** Words the template's author wrote, which name a field only within braces. */
const WORDS = new Set(['heading', 'label', 'text', 'addLabel', 'tooltip', 'slots', 'unit', 'entry']);

const inBraces = (text: string, keys: ReadonlySet<string>): boolean =>
  [...text.matchAll(/\{([^{}]*)\}/g)].some(([, inside = '']) => inside.split(/[^\w-]+/).some((word) => keys.has(word)));

/** Whether `part` (a block without the ones it holds, or a field) shows a value of one of `keys`. */
function names(part: unknown, keys: ReadonlySet<string>, words = false): boolean {
  if (typeof part === 'string') return (!words && keys.has(part)) || inBraces(part, keys);
  if (Array.isArray(part)) return part.some((entry) => names(entry, keys, words));
  return isObject(part) && Object.entries(part).some(([name, value]) => !SHOWS_NOTHING.has(name) && names(value, keys, words || WORDS.has(name)));
}

/** Every field players may not see, and every one made from it. */
function hiddenFields(template: Rec): Set<string> {
  const hidden = new Set<string>();
  for (const [key, access] of Object.entries(isObject(template.players) ? template.players : {})) {
    if (key !== 'name' && access !== 'edit' && access !== 'read') hidden.add(key);
  }
  for (const field of fieldsOf(template).values()) {
    if (playerAccess(template, field) === 'hidden') hidden.add(field.key);
    // The name and pictures are everyone's, whatever is set for them.
    else hidden.delete(field.key);
  }
  const raw = (Array.isArray(template.fields) ? template.fields : []).filter(isObject);
  for (let before = -1; before !== hidden.size && hidden.size > 0;) {
    before = hidden.size;
    for (const field of raw) if (typeof field.key === 'string' && names(field, hidden)) hidden.add(field.key);
  }
  return hidden;
}

/** The parts of Atlas's card of `template` that show players what it hides from them; none where it hides nothing. */
export function hiddenParts(template: unknown): HiddenParts {
  const parts: HiddenParts = { blocks: [], headings: [], fields: [] };
  if (!isObject(template)) return parts;
  const hidden = hiddenFields(template);
  if (hidden.size === 0) return parts;
  parts.fields = [...hidden];
  const walk = (blocks: unknown, depth: number): void => {
    for (const block of Array.isArray(blocks) ? blocks : []) {
      if (!isObject(block) || typeof block.id !== 'string') continue;
      if (CONTAINERS.has(block.type) && depth < MAX_DEPTH) {
        if (names(block, hidden)) parts.headings.push(block.id);
        walk(block.blocks, depth + 1);
      } else if (block.type === 'metric') {
        // Its numbers go one by one (`fields`); one that is worked out from a hidden field takes the block along.
        const { fields: _fields, ...rest } = block;
        if (names(rest, hidden)) parts.blocks.push(block.id);
      } else if (block.type === 'script' || CONTAINERS.has(block.type) || names(block, hidden)) parts.blocks.push(block.id);
    }
  };
  walk(isObject(template.layout) ? template.layout.blocks : null, 0);
  return parts;
}

/** A field whose value a token keeps while it is played. */
export interface TrackedField {
  /** What the token keeps it under (`resources`). */
  key: string;
  counts: 'up' | 'down';
  access: PlayerAccess;
}

/** The name a token keeps a field's value under, as Atlas makes it of the field's key. */
export function resourceKey(name: string): string {
  const plain = name.toLowerCase().replace(/[\s_-]/g, '');
  return plain === 'health' || plain === 'hitpoints' ? 'hp' : plain;
}

/** Every number field of `template` a token keeps the value of: one that says how it counts, or that a track shows. */
export function trackedFields(template: unknown): Map<string, TrackedField> {
  const tracked = new Map<string, TrackedField>();
  if (!isObject(template)) return tracked;
  const shown = new Map<string, 'up' | 'down'>();
  const direction = (value: unknown): 'up' | 'down' => (value === 'up' ? 'up' : 'down');
  const walk = (blocks: unknown, depth: number): void => {
    for (const block of Array.isArray(blocks) && depth <= MAX_DEPTH ? blocks : []) {
      if (!isObject(block)) continue;
      if (block.type === 'track' && !block.resource && typeof block.field === 'string' && !shown.has(block.field)) shown.set(block.field, direction(block.counts));
      walk(block.blocks, depth + 1);
    }
  };
  walk(isObject(template.layout) ? template.layout.blocks : null, 0);
  const fields = fieldsOf(template);
  for (const raw of Array.isArray(template.fields) ? template.fields : []) {
    const field = isObject(raw) && typeof raw.key === 'string' ? fields.get(raw.key) : undefined;
    if (!field || field.type !== 'number') continue;
    const counts = isObject((raw as Rec).tracks) ? direction(((raw as Rec).tracks as Rec).counts) : shown.get(field.key);
    if (counts) tracked.set(field.key, { key: resourceKey(field.key), counts, access: playerAccess(template, field) });
  }
  return tracked;
}

/** The track blocks of `template` that show one of the token's own resources in place of their field's value. */
export function resourceBlocks(template: unknown): Set<string> {
  const found = new Set<string>();
  const walk = (blocks: unknown, depth: number): void => {
    for (const block of Array.isArray(blocks) && depth <= MAX_DEPTH ? blocks : []) {
      if (!isObject(block)) continue;
      if (block.type === 'track' && block.resource && typeof block.id === 'string') found.add(block.id);
      walk(block.blocks, depth + 1);
    }
  };
  if (isObject(template) && isObject(template.layout)) walk(template.layout.blocks, 0);
  return found;
}
