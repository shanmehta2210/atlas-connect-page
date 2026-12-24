/**
 * What a hero owns, read from their note and changed there: the weapons and the armor they have on, the ones they carry
 * (a table of the same shape under the same name with `_pack` behind it), and their other things, some of which are used
 * up. Putting something on or away moves its row from one table to the other and changes the numbers the hero has from
 * it (Evasion, damage thresholds, Armor Score, traits) by the difference, so what else is in them stays. Tables and
 * numbers are found by the template's own fields and headings. A change names a row by its id: nothing a player sent is
 * ever written. Pure but for `noteGear`.
 */
import { TFile, type App } from 'obsidian';
import { PLAY_LIMITS, type CardItem } from '../../packages/atlas-host/src/sheets/cardPlay';
import { TRAIT_NAMES, type TraitName } from '../../packages/atlas-host/src/sheets/abilityText';
import { resourceKey, trackedFields } from '../../packages/atlas-host/src/sheets/templateCards';

type Rec = Record<string, unknown>;
const isObject = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

// ── What things are, by name ─────────────────────────────────────────────

/** Things known by their name, from a file the GM keeps (`items.json` in Connect's folder): a line in an inventory then needs no more than that. */
export interface GearBook {
  /** Trait and range, damage, feature, and the hand it takes. */
  weapons: ReadonlyMap<string, { cells: readonly string[]; hand?: CardItem['hand'] }>;
  /** Base thresholds, base score, feature. */
  armors: ReadonlyMap<string, { cells: readonly string[] }>;
  /** What using one up does. */
  consumables: ReadonlyMap<string, string>;
}
export const NO_BOOK: GearBook = { weapons: new Map(), armors: new Map(), consumables: new Map() };

const nameKey = (name: string): string => name.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
const HANDS: ReadonlySet<unknown> = new Set(['primary', 'secondary', 'both']);

/** The file's things, as far as they are well-formed. */
export function readBook(value: unknown): GearBook {
  const entries = (part: unknown): Array<[string, unknown]> => (isObject(part) ? Object.entries(part).map(([name, about]) => [nameKey(name), about]) : []);
  const texts = (about: unknown, most: number): string[] | null => (Array.isArray(about) && about.slice(0, most).every((cell) => typeof cell === 'string') ? about.slice(0, most) as string[] : null);
  if (!isObject(value)) return NO_BOOK;
  return {
    weapons: new Map(entries(value.weapons).flatMap(([name, about]) => {
      const cells = texts(about, 3);
      const hand = Array.isArray(about) && HANDS.has(about[3]) ? about[3] as CardItem['hand'] : undefined;
      return cells ? [[name, { cells, ...(hand ? { hand } : {}) }] as const] : [];
    })),
    armors: new Map(entries(value.armors).flatMap(([name, about]) => {
      const cells = texts(about, 3);
      return cells ? [[name, { cells }] as const] : [];
    })),
    consumables: new Map(entries(value.consumables).filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
  };
}

// ── The template's tables ────────────────────────────────────────────────

type Kind = CardItem['kind'];
/** The numbers of a hero that what they have on changes. */
type Numbered = 'evasion' | 'major' | 'severe' | 'armor' | TraitName;

export interface GearShape {
  /** The tables, by the note's own names for them. */
  worn: Partial<Record<Kind, string>>;
  pack: Partial<Record<Kind, string>>;
  /** How many of a thing there are and what using it up does, by their columns; its name is the first. */
  items: { count?: number; says?: number };
  numbers: Partial<Record<Numbered, string>>;
  level?: string;
  /** Which way the token counts Armor Slots. */
  armorCounts: 'up' | 'down';
}

const NUMBERS: ReadonlyArray<readonly [Numbered, RegExp]> = [['evasion', /^evasion$/i], ['major', /^major(?:[ _]threshold)?$/i], ['severe', /^severe(?:[ _]threshold)?$/i], ['armor', /^armou?r(?:[ _](?:score|slots?))?$/i]];

/** The tables and numbers a template has for a hero's gear; null where it has none to change. */
export function gearShape(template: unknown): GearShape | null {
  if (!isObject(template) || !Array.isArray(template.fields)) return null;
  const shape: GearShape = { worn: {}, pack: {}, items: {}, numbers: {}, armorCounts: 'down' };
  const fields = template.fields.filter((field): field is Rec & { key: string } => isObject(field) && typeof field.key === 'string');
  const tables = new Map(fields.filter((field) => field.type === 'scores' && Array.isArray(field.slots)).map((field) => [field.key, (field.slots as unknown[]).map((slot) => (typeof slot === 'string' ? slot : ''))]));
  for (const [key, slots] of tables) {
    if (key.endsWith('_pack')) continue;
    const has = (words: RegExp): boolean => slots.some((slot) => words.test(slot));
    const kind = has(/\bdamage\b/i) ? 'weapon' : has(/\bthresholds?\b/i) && has(/\bscore\b/i) ? 'armor' : /^(?:inventory|items?|equipment|backpack)$/i.test(slots[0] ?? '') || /^(?:inventory|items?)$/i.test(key) ? 'item' : null;
    if (kind === 'item') {
      if (shape.pack.item) continue;
      shape.pack.item = key;
      const count = slots.findIndex((slot, column) => column > 0 && /^(?:number|amount|quantity|qty|count|#|\u00d7)$/i.test(slot.trim()));
      const says = slots.findIndex((slot, column) => column > 0 && /\b(?:used?|uses|using|effect|does)\b/i.test(slot));
      shape.items = { ...(count > 0 ? { count } : {}), ...(says > 0 ? { says } : {}) };
    } else if (kind && !shape.worn[kind]) {
      shape.worn[kind] = key;
      if (tables.has(`${key}_pack`)) shape.pack[kind] = `${key}_pack`;
    }
  }
  for (const field of fields) {
    const names = [field.key, typeof field.label === 'string' ? field.label : ''];
    if (field.type === 'scores' || field.type === 'entries') continue;
    for (const [number, words] of NUMBERS) if (!shape.numbers[number] && names.some((name) => words.test(name.trim()))) shape.numbers[number] = field.key;
    const trait = field.key.length >= 3 ? TRAIT_NAMES.find((name) => name.startsWith(field.key.toLowerCase())) : undefined;
    if (trait && !shape.numbers[trait]) shape.numbers[trait] = field.key;
    if (/^level$/i.test(field.key)) shape.level = field.key;
  }
  shape.armorCounts = trackedFields(template).get(shape.numbers.armor ?? '')?.counts ?? 'down';
  return shape.pack.weapon || shape.pack.armor || shape.pack.item ? shape : null;
}

// ── What the note holds ──────────────────────────────────────────────────

/** A thing of the hero's, with where its row is. */
export interface GearThing {
  item: Omit<CardItem, 'ways' | 'boons'>;
  field: string;
  row: number;
  /** Its row, whole: with what the book says of it where the note has only a name. */
  cells: string[];
}

/** A cell as plain words: no emphasis, a link by its name. */
const plain = (cell: unknown): string => (typeof cell === 'string' || typeof cell === 'number' ? String(cell) : '')
  .replace(/\u200b/g, '').replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/[*_`]{1,3}(?=\S)|(?<=\S)[*_`]{1,3}/g, '').replace(/\s+/g, ' ').trim();

/** "Torch \u00d73", "Torch (3)", "3x Torch": the thing and how many. "50ft of Rope" is one. */
function counted(name: string): { name: string; count: number } {
  const after = /^(.+?)\s*(?:[x\u00d7]\s?(\d{1,3})|\((\d{1,3})\))$/i.exec(name);
  if (after) return { name: after[1]!.trim(), count: Number(after[2] ?? after[3]) };
  const before = /^(\d{1,3})\s?[x\u00d7]\s+(.+)$/i.exec(name);
  return before ? { name: before[2]!.trim(), count: Number(before[1]) } : { name, count: 1 };
}

const rowsOf = (note: Rec, field: string | undefined): string[][] | null => {
  const rows = field === undefined ? null : note[field];
  if (rows === undefined || rows === null) return [];
  return Array.isArray(rows) && rows.every((row) => Array.isArray(row) || typeof row === 'string') ? rows.map((row) => (Array.isArray(row) ? row : [row]).map((cell) => (typeof cell === 'string' ? cell : cell === null || cell === undefined ? '' : String(cell)))) : null;
};
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}\u2026` : text);

/** The things of a hero, in the order their note has them, what they have on first. `shown`: only what is in these tables. */
export function gearOf(note: Rec, shape: GearShape, book: GearBook, shown?: ReadonlySet<string>): GearThing[] {
  const things: GearThing[] = [];
  const ids = new Set<string>();
  const read = (field: string | undefined, kind: Kind, worn: boolean): void => {
    if (field === undefined || (shown && !shown.has(field))) return;
    for (const [row, cells] of (rowsOf(note, field) ?? []).entries()) {
      const { name, count } = kind === 'item' ? countOf(cells) : { name: plain(cells[0]), count: 1 };
      if (!name || things.length >= PLAY_LIMITS.items) continue;
      // An inventory may hold a weapon or an armor by its name alone.
      const known = nameKey(name);
      const is: Kind = kind !== 'item' ? kind : book.weapons.has(known) && shape.worn.weapon ? 'weapon' : book.armors.has(known) && shape.worn.armor ? 'armor' : 'item';
      const about = is === 'weapon' ? book.weapons.get(known) : is === 'armor' ? book.armors.get(known) : undefined;
      const own = kind === 'item' ? [] : cells.slice(1);
      const whole = is === 'item' ? cells : [name, ...[0, 1, 2].map((at) => own[at]?.trim() || about?.cells[at] || '')];
      const says = is === 'item' ? plain(shape.items.says === undefined ? '' : cells[shape.items.says]) || (book.consumables.get(known) ?? '') : plain(whole[3]);
      const facts = is === 'weapon' ? [plain(whole[1]), plain(whole[2])] : is === 'armor' ? [plain(whole[1]), whole[2] ? `Score ${plain(whole[2])}` : ''] : [];
      const hand = is === 'weapon' ? book.weapons.get(known)?.hand : undefined;
      const slug = `${worn ? 'on' : 'in'}-${known.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60)}`;
      let id = slug;
      for (let n = 2; ids.has(id); n += 1) id = `${slug}~${n}`;
      ids.add(id);
      things.push({
        field, row, cells: whole,
        item: {
          id, name: cut(name, PLAY_LIMITS.text), kind: is, ...(worn ? { worn: true as const } : {}), ...(count > 1 ? { count: Math.min(count, PLAY_LIMITS.number) } : {}), ...(hand ? { hand } : {}),
          ...(facts.some(Boolean) ? { about: cut(facts.filter(Boolean).join(' \u00b7 '), PLAY_LIMITS.about) } : {}), ...(says ? { says: cut(says, PLAY_LIMITS.says) } : {}),
        },
      });
    }
  };
  const countOf = (cells: readonly string[]): { name: string; count: number } => {
    const found = counted(plain(cells[0]));
    const written = shape.items.count === undefined ? '' : plain(cells[shape.items.count]);
    return /^\d{1,3}$/.test(written) ? { name: found.name, count: Number(written) } : found;
  };
  // Something on that cannot be put away stays the table's: there is nowhere for it.
  if (shape.pack.weapon) read(shape.worn.weapon, 'weapon', true);
  if (shape.pack.armor) read(shape.worn.armor, 'armor', true);
  read(shape.pack.weapon, 'weapon', false);
  read(shape.pack.armor, 'armor', false);
  read(shape.pack.item, 'item', false);
  return things;
}

// ── The numbers ──────────────────────────────────────────────────────────

/** Words that make a bonus one for some moments only. */
const ONLY = /\b(?:when|while|until|on an?|after|before|if|once|against|during|within|targets?|each|spend|mark|rolls?)\b/i;
const sum = (into: Partial<Record<Numbered, number>>, what: Numbered, value: number): void => { into[what] = (into[what] ?? 0) + value; };

/** What the words of a feature always give: "\u22121 to all character traits and Evasion" but not "+2 to Evasion when you\u2026". */
export function steadyBonuses(text: string): Partial<Record<Numbered, number>> {
  const found: Partial<Record<Numbered, number>> = {};
  for (const clause of text.replace(/^[^:.;]{1,40}:\s*/, '').split(/[;.]\s*/)) {
    const match = /([+\u2212\u2013-])\s?(\d{1,2})\s+(?:(?:bonus|penalty)\s+)?(?:to\s+)?(?:your\s+)?(.+)$/i.exec(clause);
    if (!match || ONLY.test(clause)) continue;
    const value = (match[1] === '+' ? 1 : -1) * Number(match[2]);
    const to = match[3]!.toLowerCase();
    if (/\barmou?r score\b/.test(to)) sum(found, 'armor', value);
    if (/\bevasion\b/.test(to)) sum(found, 'evasion', value);
    if (/\bmajor\b/.test(to) || /\bdamage thresholds\b/.test(to)) sum(found, 'major', value);
    if (/\bsevere\b/.test(to) || /\bdamage thresholds\b/.test(to)) sum(found, 'severe', value);
    for (const trait of TRAIT_NAMES) if (new RegExp(`\\b${trait}\\b`).test(to) || /\ball (?:character )?traits\b/.test(to)) sum(found, trait, value);
  }
  return found;
}

/** Everything a thing gives while it is on: an armor its thresholds and its score too. */
function bonusesOf({ item, cells }: GearThing): Partial<Record<Numbered, number>> {
  const found = steadyBonuses(plain(cells[3]));
  if (item.kind !== 'armor') return found;
  const [major, severe] = (plain(cells[1]).match(/\d+/g) ?? []).map(Number);
  const score = /\d+/.exec(plain(cells[2]))?.[0];
  if (major !== undefined && severe !== undefined) {
    sum(found, 'major', major);
    sum(found, 'severe', severe);
  }
  if (score !== undefined) sum(found, 'armor', Number(score));
  return found;
}

const numberIn = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const match = typeof value === 'string' ? /^\s*([+\u2212-]?)\s?(\d{1,3})\s*$/.exec(value) : null;
  return match ? (match[1] === '' || match[1] === '+' ? 1 : -1) * Number(match[2]) : null;
};
/** The number as the note writes it: "+1" stays a text with its sign. */
const asWritten = (before: unknown, value: number): unknown => (typeof before === 'string' ? `${value >= 0 && /^\s*[+\u2212-]/.test(before) ? '+' : ''}${value}` : value);

// ── Changes ──────────────────────────────────────────────────────────────

/** What is done with a thing, by its id. */
export type GearChange =
  | { do: 'wear'; item: string; away: readonly string[] }
  | { do: 'stow'; item: string }
  | { do: 'spend'; item: string }
  /** Puts one back that was not used after all, as its row was. */
  | { do: 'give'; cells: readonly string[] };

export interface GearDone {
  /** What went on, was put away or used up. */
  thing: GearThing;
  /** How many are left of what was used up. */
  left?: number;
  /** The Armor Score before and after, what the token keeps it under, and the armors put away and on. */
  armor?: { key: string; counts: 'up' | 'down'; before: number; after: number; off?: string; on?: string };
}

/** Changes the note's fields; null, and nothing changed, where the thing is not there any more or there is nothing to do. */
export function changeGear(note: Rec, shape: GearShape, book: GearBook, change: GearChange): GearDone | null {
  const items = shape.pack.item;
  if (change.do === 'give') {
    const rows = rowsOf(note, items);
    if (!items || !rows) return null;
    const name = counted(plain(change.cells[0])).name;
    const there = gearOf(note, shape, book).find((thing) => thing.field === items && nameKey(thing.item.name) === nameKey(name));
    if (there) setCount(rows, there, shape, (there.item.count ?? 1) + 1);
    else rows.push([...change.cells]);
    note[items] = rows;
    return { thing: there ?? { item: { id: '', name, kind: 'item' }, field: items, row: rows.length - 1, cells: [...change.cells] } };
  }
  const things = gearOf(note, shape, book);
  const thing = things.find(({ item }) => item.id === change.item);
  if (!thing) return null;
  if (change.do === 'spend') {
    const rows = rowsOf(note, thing.field);
    if (thing.item.kind !== 'item' || !rows || !items) return null;
    const left = (thing.item.count ?? 1) - 1;
    if (left > 0) setCount(rows, thing, shape, left);
    else rows.splice(thing.row, 1);
    note[thing.field] = rows;
    // One of them, as it would lie there alone.
    const cells = [...thing.cells];
    cells[0] = thing.item.name;
    if (shape.items.count !== undefined && cells[shape.items.count]) cells[shape.items.count] = '1';
    return { thing: { ...thing, cells }, left };
  }
  const { kind } = thing.item;
  if (kind === 'item') return null;
  const wornField = shape.worn[kind];
  const packField = shape.pack[kind];
  if (!wornField || (change.do === 'wear') === (thing.item.worn === true)) return null;
  const on = things.filter(({ item }) => item.worn && item.kind === kind);
  // One armor at a time; of the weapons the player says which make room.
  const away = change.do === 'stow' ? [thing] : kind === 'armor' ? on : on.filter(({ item }) => change.away.includes(item.id));
  if (change.do === 'wear' && kind === 'weapon' && away.length !== new Set(change.away).size) return null;
  if (away.length > 0 && !packField) return null;
  const worn = rowsOf(note, wornField);
  const pack = packField ? rowsOf(note, packField) : [];
  if (!worn || !pack) return null;
  const gone = new Set(away.map(({ row }) => row));
  const place = away.length > 0 ? Math.min(...gone) : worn.length;
  const kept = worn.flatMap((row, at) => (gone.has(at) ? (at === place && change.do === 'wear' ? [thing.cells] : []) : row.some((cell) => plain(cell)) ? [row] : []));
  if (change.do === 'wear' && gone.size === 0) kept.push(thing.cells);
  const left = pack.filter((row, at) => row.some((cell) => plain(cell)) && !(change.do === 'wear' && thing.field === packField && at === thing.row));
  left.push(...away.map(({ cells }) => cells));
  if (change.do === 'wear' && thing.field === items) {
    const rows = rowsOf(note, items)!;
    if ((thing.item.count ?? 1) > 1) setCount(rows, thing, shape, thing.item.count! - 1);
    else rows.splice(thing.row, 1);
    note[items] = rows;
  }
  note[wornField] = kept;
  if (packField) note[packField] = left;
  const more: Partial<Record<Numbered, number>> = {};
  const add = (bonuses: Partial<Record<Numbered, number>>, by: 1 | -1): void => {
    for (const [what, value] of Object.entries(bonuses) as Array<[Numbered, number]>) sum(more, what, by * value);
  };
  if (change.do === 'wear') add(bonusesOf(thing), 1);
  for (const old of away) add(bonusesOf(old), -1);
  // Without an armor the Severe threshold is twice the level: the level again in place of the armor's.
  const level = shape.level === undefined ? null : numberIn(note[shape.level]);
  if (kind === 'armor' && level !== null) {
    if (on.length === 0) sum(more, 'severe', -level);
    if (change.do === 'stow') sum(more, 'severe', level);
  }
  const before = numberIn(note[shape.numbers.armor ?? '']);
  for (const [what, value] of Object.entries(more) as Array<[Numbered, number]>) {
    const field = shape.numbers[what];
    const now = field === undefined ? null : numberIn(note[field]);
    if (field === undefined || now === null || value === 0) continue;
    const least = TRAIT_NAMES.includes(what as TraitName) ? -99 : 0;
    note[field] = asWritten(note[field], Math.max(least, now + value));
  }
  const after = numberIn(note[shape.numbers.armor ?? '']);
  const swapped = kind === 'armor' ? { ...(on[0] ? { off: nameKey(on[0].item.name) } : {}), ...(change.do === 'wear' ? { on: nameKey(thing.item.name) } : {}) } : {};
  return {
    thing,
    ...(before !== null && after !== null && (before !== after || kind === 'armor') ? { armor: { key: resourceKey(shape.numbers.armor!), counts: shape.armorCounts, before, after, ...swapped } } : {}),
  };
}

/** Writes how many there are where the note does: in the column for it, else behind the name. */
function setCount(rows: string[][], { row, item }: GearThing, shape: GearShape, count: number): void {
  const cells = rows[row]!;
  if (shape.items.count !== undefined) {
    while (cells.length <= shape.items.count) cells.push('');
    cells[shape.items.count] = String(count);
    cells[0] = counted(cells[0]!).name;
  } else cells[0] = count > 1 ? `${item.name} \u00d7${count}` : item.name;
}

/** Changes what the hero of the note at `path` owns; null where that cannot be done, and the note is then as it was. */
export async function noteGear(app: App, path: string, template: unknown, book: GearBook, change: GearChange): Promise<GearDone | null> {
  const file = app.vault.getAbstractFileByPath(path);
  const shape = gearShape(template);
  if (!(file instanceof TFile) || !shape) return null;
  let done: GearDone | null = null;
  const nothing = new Error('Nothing to change');
  try {
    await app.fileManager.processFrontMatter(file, (note: unknown) => {
      done = isObject(note) ? changeGear(note, shape, book, change) : null;
      // Left before anything is written.
      if (!done) throw nothing;
    });
  } catch (error) {
    if (error !== nothing) console.warn('[Atlas VTT Connect] A hero\u2019s gear could not be changed:', error);
    return null;
  }
  return done;
}
