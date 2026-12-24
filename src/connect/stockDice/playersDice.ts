/**
 * The dice players roll where their game gives them others than the GM's. In Daggerheart the GM rolls a d20 and the
 * players roll two d12, one for Hope and one for Fear: a collection set to Atlas's Daggerheart system rolls its own dice
 * set for the GM, as Atlas's toolbar does, and the duality dice for players. Those are the vault's own dice set of two
 * d12 on which doubles are critical (`atlas-vtt/dice-sets`: its colours, its advantage), else Connect's. In every other
 * game players roll the collection's own set, as in Atlas's online play (`setFor` is null).
 *
 * The player page tells the two dice apart by their names, so a duality set that does not name both is rolled with its
 * first die named Hope and its second Fear. Only the roll carries the names: the vault's set is never written to.
 */
import type { App, EventRef, TAbstractFile } from 'obsidian';
import type { DiceRules } from '@atlas-vtt/api-types';
import { lookOf, type DiceLook } from '../../app/online/diceLook';

export const DICE_SET_FOLDER = 'atlas-vtt/dice-sets';
/** Atlas's own Daggerheart system, as a collection names it (`systemPresetId`). */
export const DAGGERHEART_PRESET = 'builtin:daggerheart';

/** Dice of one kind in a set, as Atlas keeps them. */
interface SetDice {
  readonly count: number;
  readonly sides: number;
  readonly name?: string;
  readonly colour?: string;
}

/** A dice set as Atlas's dice tool takes it for one roll (`rollDice`'s `set`). */
export interface PlayersDiceSet {
  readonly id: string;
  readonly name: string;
  readonly builtIn: boolean;
  readonly dice: readonly SetDice[];
  readonly crit: 'doubles';
  /** What advantage and disadvantage add, as Atlas keeps it. */
  readonly advantage?: unknown;
  readonly disadvantage?: unknown;
}

/** What a map's collection says of its game and dice (`stockGame` in `stockRules.ts`). */
export interface CollectionGame {
  readonly systemPresetId: unknown;
  /** The dice set Atlas rolls on the map, where a view shows it. */
  readonly diceSet: unknown;
}

const HOPE = { name: 'Hope', colour: '#ca8a04' } as const;
const FEAR = { name: 'Fear', colour: '#1f1e21' } as const;
const DUALITY_SIDES = 12;

/** The duality dice of a vault that has none of its own: advantage and disadvantage are a d6, as the game has it. */
export const HOPE_AND_FEAR: PlayersDiceSet = Object.freeze({
  id: 'connect:hope-and-fear', name: 'Hope & Fear', builtIn: false,
  dice: Object.freeze([{ count: 1, sides: DUALITY_SIDES, ...HOPE }, { count: 1, sides: DUALITY_SIDES, ...FEAR }]),
  crit: 'doubles' as const, advantage: { kind: 'die', sides: 6 }, disadvantage: { kind: 'die', sides: 6 },
});

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const written = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** The two dice of a duality set, one by one; null for any other set. */
function twoTwelves(set: Record<string, unknown>): SetDice[] | null {
  if (set.crit !== 'doubles' || !Array.isArray(set.dice) || set.dice.length === 0 || set.dice.length > 2) return null;
  const dice: SetDice[] = [];
  for (const group of set.dice as unknown[]) {
    if (!isObject(group) || group.sides !== DUALITY_SIDES || (group.count !== 1 && group.count !== 2)) return null;
    const name = written(group.name);
    const colour = written(group.colour);
    const die: SetDice = { count: 1, sides: DUALITY_SIDES, ...(name ? { name } : {}), ...(colour ? { colour } : {}) };
    for (let at = 0; at < group.count; at++) dice.push(die);
  }
  return dice.length === 2 ? dice : null;
}

const isNamed = (dice: readonly SetDice[]): boolean => {
  const [first, second] = dice.map((die) => die.name?.toLowerCase());
  return first !== undefined && second !== undefined && first !== second;
};

/**
 * A stored dice set as players roll it, when it is the duality roll: two d12 on which doubles are critical, both told
 * apart by name, and by colour where the set gives both the same. Null for any other set.
 */
export function dualitySet(value: unknown): PlayersDiceSet | null {
  if (!isObject(value) || !written(value.id) || !written(value.name)) return null;
  let dice = twoTwelves(value);
  if (!dice) return null;
  const named = isNamed(dice);
  if (!named) {
    const names = dice.map((die) => die.name?.toLowerCase());
    // The one die that says which it is decides; without any, the first is Hope.
    const hope = names.includes('hope') ? names.indexOf('hope') : names.includes('fear') ? 1 - names.indexOf('fear') : 0;
    dice = dice.map((die, at) => ({ ...die, name: at === hope ? HOPE.name : FEAR.name }));
  }
  const alike = dice[0]?.colour === dice[1]?.colour;
  if (alike) dice = dice.map((die) => ({ ...die, colour: die.name?.toLowerCase() === 'fear' ? FEAR.colour : HOPE.colour }));
  return Object.freeze({
    // Another id where the roll's dice are not the stored ones: by its own id Atlas would take the collection's set instead.
    id: named && !alike ? written(value.id) : `connect:${written(value.id)}`,
    name: written(value.name), builtIn: value.builtIn === true, dice: Object.freeze(dice), crit: 'doubles' as const,
    ...(value.advantage !== undefined ? { advantage: value.advantage } : {}),
    ...(value.disadvantage !== undefined ? { disadvantage: value.disadvantage } : {}),
  });
}

/** The duality set among a vault's dice set files: one that names Hope and Fear itself, else the first by path. */
export function vaultDualitySet(files: ReadonlyArray<{ path: string; text: string }>): PlayersDiceSet | null {
  let first: PlayersDiceSet | null = null;
  for (const { text } of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      continue;
    }
    const set = dualitySet(raw);
    if (!set) continue;
    if (!set.id.startsWith('connect:') && set.dice.some((die) => die.name?.toLowerCase() === 'hope')) return set;
    first ??= set;
  }
  return first;
}

/** `set` with the player's own colours for the dice they gave one; under another id, as Atlas rolls a stored set by its own. */
export function setInLook(set: PlayersDiceSet, look: DiceLook | undefined): PlayersDiceSet {
  const dice = set.dice.map((die) => {
    const colour = lookOf(look, die.name);
    return colour === undefined || colour === die.colour ? die : { ...die, colour };
  });
  if (dice.every((die, at) => die === set.dice[at])) return set;
  return Object.freeze({ ...set, id: set.id.startsWith('connect:') ? set.id : `connect:${set.id}`, dice: Object.freeze(dice) });
}

/** The dice rules a player's tray follows with `set`. */
export const rulesOfSet = (set: PlayersDiceSet): DiceRules => Object.freeze({ defaultRoll: `2d${DUALITY_SIDES}`, crit: set.crit });

/**
 * Whether a player's roll is one for their own dice: a bare bonus, which the set's dice are added to, the set's dice
 * themselves, or any roll with a side, whose extra die the set decides. A damage roll is not, nor a d20.
 */
export function rollsWithSet(formula: string, advantage?: unknown): boolean {
  const text = formula.replace(/\s+/g, '');
  return advantage !== undefined || /^[+-]/.test(text) || new RegExp(`^2d${DUALITY_SIDES}(?![\\d!k])`, 'i').test(text);
}

const inFolder = (path: string): boolean => path.startsWith(`${DICE_SET_FOLDER}/`);

/** The dice players roll, by map: the vault's dice sets are read at once and again whenever one of them changes. */
export class PlayersDice {
  private vaultSet: PlayersDiceSet | null = null;
  private readonly refs: EventRef[] = [];
  private reading: Promise<void> | null = null;
  private again = false;

  constructor(private readonly app: App) {
    const vault = app.vault as Partial<App['vault']> | undefined;
    if (typeof vault?.on === 'function') {
      const heard = (file: TAbstractFile, old?: string): void => { if (inFolder(file.path) || (old !== undefined && inFolder(old))) this.read(); };
      this.refs.push(
        app.vault.on('create', (file) => heard(file)),
        app.vault.on('modify', (file) => heard(file)),
        app.vault.on('delete', (file) => heard(file)),
        app.vault.on('rename', (file, old) => heard(file, old)),
      );
    }
    this.read();
  }

  /** The set players roll in a collection's game; null where they roll the collection's own. */
  setFor(game: CollectionGame): PlayersDiceSet | null {
    // A collection that rolls the duality dice for everyone keeps them, its unnamed dice named for players.
    const own = dualitySet(game.diceSet);
    if (own) return own.id.startsWith('connect:') ? own : null;
    return game.systemPresetId === DAGGERHEART_PRESET ? this.vaultSet ?? HOPE_AND_FEAR : null;
  }

  dispose(): void {
    for (const ref of this.refs) this.app.vault.offref(ref);
    this.refs.length = 0;
  }

  private read(): void {
    if (this.reading) { this.again = true; return; }
    this.reading = this.load().catch(() => undefined).finally(() => {
      this.reading = null;
      if (this.again) { this.again = false; this.read(); }
    });
  }

  private async load(): Promise<void> {
    const adapter = this.app.vault?.adapter;
    if (!adapter) return;
    const files: Array<{ path: string; text: string }> = [];
    if (await adapter.exists(DICE_SET_FOLDER)) {
      for (const path of (await adapter.list(DICE_SET_FOLDER)).files) {
        if (!path.toLowerCase().endsWith('.json')) continue;
        try { files.push({ path, text: await adapter.read(path) }); } catch { /* unreadable just now: the others count */ }
      }
    }
    this.vaultSet = vaultDualitySet(files);
  }
}
