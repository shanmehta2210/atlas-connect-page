/**
 * What a player can do on Atlas's card of their token besides rolling its dice links (`cardPlay.ts`), found on the card
 * as Atlas drew it in the GM's window and marked in its markup for the page: its tracks, the Experiences to add to a
 * roll, and, on a Daggerheart hero's card, a button for each thing an ability's text says to pay, gain or roll
 * (`abilityText.ts`), its weapons' attacks and damage included, and beside an ability that has one the number the hero
 * keeps for it (`diceText.ts`: Strange Patterns' own, the size of a Combo Die). What the card's template hides from players is taken
 * off it here, before anything is sent (`templateCards.ts`). Atlas's own words are read, never its code: labels, a
 * table's headings and the texts themselves, so any template and any homebrew written like them works.
 */
import { abilityUses, TRAIT_NAMES, writtenDice, type PriceName, type TraitName } from '../../packages/atlas-host/src/sheets/abilityText';
import { PLAY_LIMITS, type CardBonus, type CardItem, type CardKeep, type CardPlay, type CardTrack, type CardUse } from '../../packages/atlas-host/src/sheets/cardPlay';
import { canDie } from '../../packages/atlas-host/src/sheets/cardDeath';
import { canRest } from '../../packages/atlas-host/src/sheets/cardRest';
import { damageRulesIn, keepIn, switchIn, type AbilityKeep, type DamageRules } from '../../packages/atlas-host/src/sheets/diceText';
import { boonsIn } from '../../packages/atlas-host/src/sheets/itemText';
import { hiddenParts, resourceBlocks, trackedFields } from '../../packages/atlas-host/src/sheets/templateCards';

const all = (root: ParentNode, selector: string): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>(selector));
const textIn = (root: ParentNode | null, selector: string): string => root?.querySelector(selector)?.textContent?.trim() ?? '';
const cut = (text: string): string => text.slice(0, PLAY_LIMITS.text).trim();
const wholeNumber = (text: string | null | undefined): number | null => {
  const match = /^\s*([+\u2212-]?\d+)\b/.exec(text ?? '');
  return match ? Number(match[1]!.replace('\u2212', '-')) : null;
};
/** Elements by one of their attributes, whatever its value holds. */
const having = (root: ParentNode, selector: string, attribute: string, value: string): HTMLElement[] =>
  all(root, selector).filter((element) => element.getAttribute(attribute) === value);

// ── What players may not see ─────────────────────────────────────────────

/** Takes off a card what its template hides from players, with the sections and tabs that leaves empty. */
export function dropHidden(root: Element, template: unknown): void {
  const { blocks, headings, fields } = hiddenParts(template);
  if (blocks.length + headings.length + fields.length === 0) return;
  for (const id of blocks) having(root, '[data-block-id]', 'data-block-id', id).forEach((block) => block.remove());
  for (const id of headings) having(root, '[data-block-id]', 'data-block-id', id).forEach((block) => block.querySelector('.atlas-sb-section-heading')?.remove());
  for (const field of fields) having(root, '.atlas-sb-metric__number, .atlas-sb-header [data-prop]', 'data-prop', field).forEach((part) => part.remove());
  // The header's hit points carry the hit dice beside them, under no name of their own.
  if (fields.includes('hit_dice')) all(root, '[data-block-id="header-hp"]').forEach((part) => part.remove());
  // Inside out, so a section that held only an empty one goes too.
  for (const holder of all(root, '[data-block="section"], [data-block="row"], [data-block="metric"]').reverse()) {
    if (!holder.querySelector('.atlas-sb-item, .atlas-sb-metric__number')) holder.remove();
  }
  for (const divider of all(root, '[data-block="divider"]')) {
    const next = divider.nextElementSibling;
    if (!next || next.getAttribute('data-block') === 'divider') divider.remove();
  }
}

/** A value too short or too common to tell where it stands: a number, a word of a few letters. */
const TELLING = 6;

/** Whether words of a field `template` hides from players are left on a card after `dropHidden`; `fields` are the note's. */
export function stillShows(root: Element, template: unknown, fields: unknown): boolean {
  const { blocks, fields: hidden } = hiddenParts(template);
  if (blocks.length + hidden.length === 0) return false;
  // None of the marks what is hidden is found by: whatever it is, it is still there.
  if (!root.querySelector('[data-block-id]')) return true;
  const plain = (text: string): string => text.replace(/[\s*_`[\]\u200b]+/g, '').toLowerCase();
  const shown = plain(root.textContent ?? '');
  const words = (value: unknown): string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(words) : []);
  const note = typeof fields === 'object' && fields !== null ? fields as Record<string, unknown> : {};
  const open = new Set(Object.entries(note).filter(([key]) => !hidden.includes(key)).flatMap(([, value]) => words(value)).map(plain));
  return hidden.flatMap((key) => words(note[key])).map(plain).some((text) => text.length >= TELLING && !open.has(text) && shown.includes(text));
}

/** Atlas's tabs are buttons, which no player's card holds: each becomes an element the page makes a tab of again. */
export function readyTabs(root: Element): void {
  for (const list of all(root, '[role="tablist"]')) {
    const tabs = all(list, '[role="tab"]').map((button) => {
      const panel = having(root, '[role="tabpanel"]', 'id', button.getAttribute('aria-controls') ?? '')[0] ?? null;
      const tab = createDiv();
      for (const { name, value } of Array.from(button.attributes)) if (name !== 'type') tab.setAttribute(name, value);
      tab.append(...Array.from(button.childNodes));
      button.replaceWith(tab);
      return { tab, panel };
    });
    const kept = tabs.filter(({ tab, panel }) => {
      const holds = panel?.querySelector('.atlas-sb-item .atlas-sb-item, .atlas-sb-stack > *, .atlas-sb-item:not([data-block="section"])') ?? null;
      if (holds) return true;
      tab.remove();
      panel?.remove();
      return false;
    });
    kept.forEach(({ tab, panel }, index) => {
      const name = `${tab.dataset.sbTabFor ?? 'tab'}`;
      tab.setAttribute('data-connect-tab', name);
      panel!.setAttribute('data-connect-panel', name);
      if (index === 0 && !kept.some((other) => other.tab.getAttribute('aria-selected') === 'true')) tab.setAttribute('aria-selected', 'true');
      panel!.hidden = tab.getAttribute('aria-selected') !== 'true';
    });
  }
}

// ── Tracks, bonuses, numbers ─────────────────────────────────────────────

const PRICES: ReadonlyArray<readonly [RegExp, PriceName]> = [
  [/^hope$/i, 'hope'], [/^stress$/i, 'stress'], [/^armou?r(?: slots?)?$/i, 'armor'], [/^(?:hit ?points?|hp|health)$/i, 'hp'], [/^focus$/i, 'focus'], [/^favou?r$/i, 'favor'],
];
const priceOf = (...names: string[]): PriceName | undefined => {
  for (const name of names) {
    const found = PRICES.find(([pattern]) => pattern.test(name.replace(/_field$/, '').replace(/[_:]/g, ' ').trim()));
    if (found) return found[1];
  }
  return undefined;
};

/** The label a value of the card stands under. */
const labelOf = (item: Element): string => textIn(item, '.atlas-sb-label').replace(/:$/, '');

function findTracks(root: Element, template: unknown): CardTrack[] {
  const tracked = trackedFields(template);
  const elsewhere = resourceBlocks(template);
  const tracks = new Map<string, CardTrack>();
  if (tracked.size === 0) return [];
  for (const item of all(root, '[data-prop]')) {
    const name = item.dataset.prop ?? '';
    const field = tracked.get(name);
    if (!field || field.access === 'hidden' || elsewhere.has(item.dataset.blockId ?? '')) continue;
    // Drawn as boxes, as a bar with its numbers, or as the numbers alone ("5 / 6").
    const meter = item.querySelector<HTMLElement>('[role="meter"]');
    const numbers = meter ? null : item.querySelector<HTMLElement>('.atlas-sb-tracked');
    const shown = meter ?? numbers;
    if (!shown || shown.dataset.connectTrack) continue;
    const max = meter ? Number(meter.getAttribute('aria-valuemax')) : wholeNumber(textIn(numbers, '.atlas-sb-tracked__max').replace(/^\W+/, ''));
    const now = meter ? Number(meter.getAttribute('aria-valuenow')) : wholeNumber(numbers?.textContent);
    if (max === null || !Number.isInteger(max) || max < 1 || max > PLAY_LIMITS.number) continue;
    // Drawn for no token yet, it shows what it starts with; one drawn the other way round than its value is kept is Atlas's to show, not to change.
    if (now !== (field.counts === 'down' ? max : 0)) continue;
    if (!tracks.has(field.key) && tracks.size >= PLAY_LIMITS.tracks) continue;
    const label = labelOf(item) || name;
    const of = priceOf(label, name);
    if (!tracks.has(field.key)) tracks.set(field.key, { key: field.key, label: cut(label), max, counts: field.counts, ...(of ? { of } : {}), ...(field.access === 'read' ? { fixed: true } : {}) });
    (shown.closest<HTMLElement>('.atlas-sb-gauge') ?? shown).setAttribute('data-connect-track', field.key);
  }
  return [...tracks.values()];
}

function findBonuses(root: Element): CardBonus[] {
  const bonuses = new Map<string, CardBonus>();
  for (const line of all(root, '[data-bonus-id]')) {
    const name = cut(line.dataset.rollName ?? '');
    const written = line.querySelector<HTMLElement>('[data-formula]')?.dataset.formula ?? textIn(line, '.atlas-sb-value');
    const value = /^\s*[+\u2212-]?\d+\s*$/.test(written) ? wholeNumber(written) : null;
    if (!name || value === null || bonuses.has(name) || bonuses.size >= PLAY_LIMITS.bonuses) {
      // Dice, or nothing the page could add by its name: no switch that does nothing.
      line.querySelector('.atlas-sb-arm')?.remove();
      continue;
    }
    const heading = textIn(line.closest('[data-block="section"]'), '.atlas-sb-section-heading');
    const experience = /experience/i.test(`${line.closest<HTMLElement>('[data-prop]')?.dataset.prop ?? ''} ${heading}`);
    bonuses.set(name, { name, value, ...(experience ? { experience: true } : {}) });
    line.setAttribute('data-connect-bonus', name);
    // An Experience is added to a roll, never rolled itself: its line is one switch, with no dice link in it.
    if (experience) for (const link of all(line, '[data-formula]')) link.replaceWith(link.textContent ?? '');
  }
  return [...bonuses.values()];
}

/** The trait a label names, written out or by its first letters ("KNO"). */
const traitOf = (label: string): TraitName | undefined => {
  const word = label.trim().toLowerCase();
  return word.length >= 3 ? TRAIT_NAMES.find((trait) => trait.startsWith(word)) : undefined;
};

function findTraits(root: Element): Map<TraitName, number> {
  const traits = new Map<TraitName, number>();
  const take = (label: string, value: string | null | undefined): void => {
    const trait = traitOf(label);
    const number = trait ? wholeNumber(value) : null;
    if (trait && number !== null && !traits.has(trait)) traits.set(trait, number);
  };
  for (const item of all(root, '.atlas-sb-metric__number, [data-block="stat"], [data-block="track"]')) take(labelOf(item), textIn(item, '.atlas-sb-value'));
  // A table with the traits as its headings.
  for (const table of tablesOf(root)) table.headings.forEach((heading, column) => take(heading, table.rows[0]?.[column]?.textContent));
  return traits;
}

/** The value beside a label ("Tier", "Proficiency"). */
function valueUnder(root: Element, label: RegExp): string {
  const item = all(root, '.atlas-sb-item, .atlas-sb-metric__number').find((candidate) => !candidate.querySelector('.atlas-sb-item') && label.test(labelOf(candidate)));
  return textIn(item ?? null, '.atlas-sb-value');
}

/** The tier of a level, as Daggerheart has them. */
const tierOfLevel = (level: number): number => (level >= 8 ? 4 : level >= 5 ? 3 : level >= 2 ? 2 : 1);

// ── Texts ────────────────────────────────────────────────────────────────

const BLOCKS = new Set(['P', 'UL', 'OL', 'DIV', 'TABLE', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'PRE']);

/** What nodes read as, a line break as a space. */
function readText(nodes: readonly Node[]): string {
  let text = '';
  for (const node of nodes) {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? '';
    else if (node.nodeType === Node.ELEMENT_NODE) text += (node as Element).tagName === 'BR' ? ' ' : readText(Array.from(node.childNodes));
  }
  return text;
}

interface Paragraph {
  nodes: Node[];
  text: string;
  /** Puts something right after it. */
  after(element: Element): void;
}

/** A text's paragraphs: Atlas writes the first without an element of its own. A list's entries are paragraphs too. */
function paragraphsOf(body: Element): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  let run: Node[] = [];
  const inside = (element: Element): void => {
    const nodes = Array.from(element.childNodes);
    paragraphs.push({ nodes, text: readText(nodes), after: (added) => element.append(added) });
  };
  const endRun = (): void => {
    const nodes = run;
    run = [];
    if (nodes.length > 0 && readText(nodes).trim()) paragraphs.push({ nodes, text: readText(nodes), after: (added) => (nodes.at(-1) as ChildNode).after(added) });
  };
  for (const node of Array.from(body.childNodes)) {
    if (!(node.nodeType === Node.ELEMENT_NODE && BLOCKS.has((node as Element).tagName))) {
      run.push(node);
      continue;
    }
    endRun();
    const element = node as Element;
    if (element.tagName === 'UL' || element.tagName === 'OL') Array.from(element.children).forEach(inside);
    else inside(element);
  }
  endRun();
  return paragraphs;
}

/** The name a paragraph starts with: bold ("**Slumber:** Make a…"), or before a colon in a table's cell ("Reloading: After…"). */
function nameIn(paragraph: Paragraph): string | null {
  const first = paragraph.nodes.find((node) => (node.textContent ?? '').trim());
  const bold = first?.nodeType === Node.ELEMENT_NODE && /^(?:STRONG|B)$/.test((first as Element).tagName) ? (first.textContent ?? '').trim().replace(/[:.]$/, '') : '';
  if (bold && bold.length <= 60) return bold;
  return /^\s*([A-Z][\w'\u2019 -]{1,40}):\s/.exec(paragraph.text)?.[1] ?? null;
}

const isBareBonus = (formula: string | undefined): boolean => /^\s*[+-]\s*\d+\s*$/.test(formula ?? '');
const plainDice = (formula: string | undefined): string => writtenDice(formula ?? '');

// ── Tables ───────────────────────────────────────────────────────────────

interface CardTable {
  headings: string[];
  /** Cells by row and column. */
  rows: HTMLElement[][];
}

/** The card's tables whole again: Atlas cuts a wide one into several beside each other, its cells numbered through. */
function tablesOf(root: Element): CardTable[] {
  return all(root, '[data-block="scores"]').map((block) => {
    const table: CardTable = { headings: [], rows: [] };
    for (const cell of all(block, '[data-table-row][data-table-col]')) {
      const row = Number(cell.dataset.tableRow);
      const column = Number(cell.dataset.tableCol);
      if (!Number.isInteger(row) || !Number.isInteger(column) || column < 0 || column > 40 || row > 200) continue;
      if (row < 0) table.headings[column] = (cell.textContent ?? '').trim();
      else (table.rows[row] ??= [])[column] = cell;
    }
    table.rows = table.rows.map((row) => Array.from(row, (cell) => cell)).filter((row) => row.some(Boolean));
    return table;
  });
}

// ── The buttons ──────────────────────────────────────────────────────────

/** A name as an id, told apart from the others of its kind. */
function idIn(ids: Set<string>, name: string): string {
  const slug = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'use';
  let id = slug;
  for (let n = 2; ids.has(id); n += 1) id = `${slug}~${n}`;
  ids.add(id);
  return id;
}

/** The weapon a text belongs to. */
type OfWeapon = Pick<CardUse, 'weapon' | 'melee'>;

/** Gathers the card's buttons, and the numbers kept beside them, each found again by its id. */
class Uses {
  readonly list: CardUse[] = [];
  readonly keeps: CardKeep[] = [];
  private readonly ids = new Set<string>();
  private readonly keepIds = new Set<string>();

  constructor(private readonly hero: { traits: ReadonlyMap<TraitName, number>; spellcast: number | undefined }) {}

  /** The buttons of one paragraph; what the hero's card does not say the numbers of is left to the text. */
  read(name: string, text: string, of: OfWeapon = {}): CardUse[] {
    const found: CardUse[] = [];
    const seen = new Set<string>();
    let limitId: string | null = null;
    for (const use of abilityUses(text)) {
      const { limit, roll, damage, when, ...rest } = use;
      const bonus = roll ? (roll.trait === 'spellcast' ? this.hero.spellcast : this.hero.traits.get(roll.trait)) : undefined;
      const kept: Omit<CardUse, 'id' | 'name'> = {
        ...rest,
        ...(roll && bonus !== undefined ? {
          roll: {
            name: roll.trait.charAt(0).toUpperCase() + roll.trait.slice(1), bonus, trait: roll.trait,
            ...(roll.difficulty !== undefined ? { difficulty: roll.difficulty } : {}), ...(roll.reaction ? { reaction: true as const } : {}), ...(roll.attack ? { attack: true as const } : {}),
          },
        } : {}),
        ...(damage && !(damage.times === 'spellcast' && (this.hero.spellcast ?? 0) < 1) ? { damage } : {}),
      };
      if (!limit && !does(kept)) continue;
      // "…clear 2 Stress on the target. On a failure, …": the same to pay either way is one button.
      const same = JSON.stringify([kept, limit]);
      if (seen.has(same)) continue;
      seen.add(same);
      const added = this.add(name, { ...kept, ...(when ? { when } : {}), ...of });
      if (!added) break;
      if (limit) {
        limitId ??= added.id;
        added.limit = { id: limitId, ...limit };
      }
      found.push(added);
    }
    return found;
  }

  add(name: string, use: Omit<CardUse, 'id' | 'name'>): CardUse | null {
    if (this.list.length >= PLAY_LIMITS.uses) return null;
    const added: CardUse = { id: idIn(this.ids, name), name: cut(name), ...use };
    this.list.push(added);
    return added;
  }

  keep(name: string, keep: AbilityKeep): CardKeep | null {
    if (this.keeps.length >= PLAY_LIMITS.keeps) return null;
    const added: CardKeep = { id: idIn(this.keepIds, name), name: cut(name), ...keep, label: cut(keep.label) };
    this.keeps.push(added);
    return added;
  }
}

const does = (use: Omit<CardUse, 'id' | 'name'>): boolean => use.cost.length > 0 || use.gain.length > 0
  || [use.roll, use.damage, use.again, use.next].some((what) => what !== undefined);

/** Where the page puts the buttons of these uses. */
const holder = (uses: readonly CardUse[]): HTMLElement => createSpan({ attr: { 'data-connect-uses': uses.map((use) => use.id).join(' ') } });
/** Where the page puts a number the hero keeps. */
const keepHolder = (keep: CardKeep): HTMLElement => createSpan({ attr: { 'data-connect-keep': keep.id } });

/**
 * The dice links of a text beside its buttons: one that shows a button's own dice does what the button does (a card's
 * "d10+2 … using your Proficiency" rolls as many as the hero has), and a bare "+1" is no roll at all, only a number.
 */
function settleLinks(nodes: readonly Node[], uses: readonly CardUse[]): void {
  for (const node of nodes) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const element = node as HTMLElement;
    for (const link of [...(element.matches('[data-formula]') ? [element] : []), ...all(element, '[data-formula]')]) {
      const use = uses.find((candidate) => candidate.damage && plainDice(candidate.damage.dice) === plainDice(link.dataset.formula));
      if (use) {
        link.removeAttribute('data-formula');
        link.setAttribute('data-connect-use', use.id);
      } else if (isBareBonus(link.dataset.formula)) link.replaceWith(...Array.from(link.childNodes));
    }
  }
}

/** The button that needs a kept number: it looks for it on the dice, or rolls a die of that size. */
const needsKept = (use: CardUse, as: AbilityKeep['as']): boolean => (as === 'number' ? use.when?.shows === 'kept' : as === 'die' && use.chain === true);

function addTextUses(body: Element, name: string, uses: Uses, of: OfWeapon = {}): void {
  // Words may describe a weapon of the hero's own: "It has Melee range and deals …".
  const range = (text: string): OfWeapon => (/\bhas Melee range\b/i.test(text) ? { melee: true } : {});
  const parts = paragraphsOf(body).map((paragraph) => ({ paragraph, found: uses.read(nameIn(paragraph) ?? name, paragraph.text, { ...range(paragraph.text), ...of }) }));
  // What is chosen in one paragraph may be looked for in the next: the ability has one number, wherever it says so.
  const said = keepIn(parts.map(({ paragraph }) => paragraph.text).join(' '));
  const at = !said ? undefined : said.as === 'count' ? parts.find(({ paragraph }) => keepIn(paragraph.text) !== null) ?? parts[0]
    : parts.find(({ found }) => found.some((use) => needsKept(use, said.as)));
  const kept = said && at ? uses.keep((at && nameIn(at.paragraph)) ?? name, said) : null;
  for (const part of parts) {
    const { paragraph, found } = part;
    settleLinks(paragraph.nodes, found);
    if (kept) for (const use of found) if (needsKept(use, kept.as)) use.keep = kept.id;
    const changes = of.weapon === undefined ? switchIn(paragraph.text) : null;
    const turned = changes ? uses.keep(nameIn(paragraph) ?? name, changes) : null;
    // Put right after the text one by one, so the last goes first.
    if (found.length > 0) paragraph.after(holder(found));
    if (turned) paragraph.after(keepHolder(turned));
    if (kept && part === at) paragraph.after(keepHolder(kept));
  }
}

const WRITTEN_DICE = /\d*d\d+(?:\s*\+\s*\d*d\d+)*(?:\s*[+-]\s*\d+(?!d))?/i;
/** A cell that says something, not a value on its own. */
const SAYS_SOMETHING = 25;

/** What the cells of a weapon's row say of its damage dice. */
function rulesOfRow(texts: readonly string[]): DamageRules | undefined {
  const found = texts.slice(1).filter((text) => text.length >= SAYS_SOMETHING).map(damageRulesIn).filter((rules) => rules !== null);
  return found.length > 0 ? Object.assign({}, ...found) as DamageRules : undefined;
}

/** A weapon's attack and damage, by the trait and the dice its row names; and the buttons of what its cells say. */
function addTableUses(table: CardTable, uses: Uses, bonusOf: (trait: TraitName | 'spellcast') => number | undefined): void {
  const damageColumn = table.headings.findIndex((heading) => /\bdamage\b/i.test(heading));
  for (const row of table.rows) {
    const texts = row.map((cell) => cell?.textContent?.trim() ?? '');
    const name = texts[0] ?? '';
    const dice = damageColumn >= 0 ? WRITTEN_DICE.exec(texts[damageColumn] ?? '') : null;
    const cell = damageColumn >= 0 ? row[damageColumn] : undefined;
    const weapon: OfWeapon = dice && cell && name ? { weapon: cut(name), ...(texts.some((text) => text.length < SAYS_SOMETHING && /\bmelee\b/i.test(text)) ? { melee: true } : {}) } : {};
    if (dice && cell && name) {
      const trait = texts.slice(1).map((text) => /\b(spellcast|agility|strength|finesse|instinct|presence|knowledge)\b/i.exec(text)?.[1]).find(Boolean)?.toLowerCase() as TraitName | 'spellcast' | undefined;
      const bonus = trait ? bonusOf(trait) : undefined;
      const rules = rulesOfRow(texts);
      const type = /\bphy/i.test(texts[damageColumn]!) ? 'physical' as const : /\bmag/i.test(texts[damageColumn]!) ? 'magic' as const : undefined;
      const written = writtenDice(dice[0]);
      const own = [
        bonus === undefined ? null : uses.add(name, { cost: [], gain: [], roll: { name: 'Attack', bonus, attack: true, ...(trait ? { trait } : {}) }, ...weapon }),
        uses.add(name, {
          cost: [], gain: [], ...weapon,
          // Written for one die, a weapon rolls as many as the hero's Proficiency; more are written out already.
          damage: { dice: written, ...(type ? { type } : {}), ...((written.match(/\d+(?=d)/g) ?? []).every((count) => count === '1') ? { times: 'proficiency' as const } : {}), ...(rules ? { rules } : {}) },
        }),
      ].filter((use): use is CardUse => use !== null);
      settleLinks(Array.from(cell.childNodes), own);
      if (own.length > 0) cell.append(holder(own));
    }
    for (const [column, said] of row.entries()) {
      if (said && column > 0 && said !== cell && texts[column]!.length >= SAYS_SOMETHING) addTextUses(said, name, uses, weapon);
    }
  }
}

/** A hero's things as their note has them (`heroGear.ts`), from the tables given. */
export type GearIn = (shown: ReadonlySet<string>) => ReadonlyArray<{ item: Omit<CardItem, 'ways' | 'boons'>; field: string }>;

/**
 * The hero's things, from the tables players see on the card, each of which is marked for the page to show them there;
 * one that is used up with the buttons its words ask for.
 */
function findGear(root: Element, gearIn: GearIn, hero: ConstructorParameters<typeof Uses>[0]): CardItem[] {
  const tables = new Map(all(root, '[data-block="scores"][data-prop]').map((block) => [block.dataset.prop!, block]));
  const things = gearIn(new Set(tables.keys()));
  for (const { field } of things.filter(({ item }) => !item.worn)) tables.get(field)?.setAttribute('data-connect-gear', '');
  const uses = new Uses(hero);
  return things.map(({ item }): CardItem => {
    if (item.kind !== 'item' || !item.says) return item;
    // What is for a roll of the hero's, or for a moment yet to come, is left to its words.
    const found = uses.read(item.name, item.says).filter((use) => does(use) && !use.when && !use.again && !use.next && !use.chain);
    const together = found.some((use) => use.roll ?? use.damage);
    const ways = (together ? [found] : found.map((use) => [use])).slice(0, PLAY_LIMITS.ways).map((way) => way.slice(0, PLAY_LIMITS.ways));
    const boons = boonsIn(item.says).slice(0, PLAY_LIMITS.ways);
    return { ...item, ways, ...(boons.length > 0 ? { boons } : {}) };
  });
}

/** Finds what a player can do on a card and marks it in its markup; undefined where there is nothing. `gearIn`: what the hero owns, where that can be changed. */
export function findPlays(root: Element, template: unknown, gearIn: GearIn | null = null): CardPlay | undefined {
  const tracks = findTracks(root, template);
  const bonuses = findBonuses(root);
  const traits = findTraits(root);
  const play: CardPlay = { tracks, bonuses, uses: [] };
  // Only a Daggerheart hero has Hope, or its six traits.
  if (tracks.some((track) => track.of === 'hope') || traits.size >= 5) {
    play.duality = true;
    const casts = TRAIT_NAMES.filter((trait) => new RegExp(`\\b${trait}\\b`, 'i').test(valueUnder(root, /^spell ?cast/i))).flatMap((trait) => (traits.has(trait) ? [{ trait, bonus: traits.get(trait)! }] : []));
    // Two classes may bring two traits: the better one, as the player would choose.
    const best = casts.reduce<(typeof casts)[number] | null>((most, one) => (most && most.bonus >= one.bonus ? most : one), null);
    if (best) {
      play.spellcast = best.bonus;
      play.casts = best.trait;
    }
    const level = wholeNumber(valueUnder(root, /^level$/i));
    const tier = wholeNumber(valueUnder(root, /^tier$/i)) ?? (level === null ? null : tierOfLevel(level));
    if (tier !== null) play.tier = tier;
    if (level !== null && level > 0) play.level = level;
    const track = tracks.find((candidate) => /^proficiency$/i.test(candidate.label) || candidate.key === 'proficiency');
    const base = track?.max ?? wholeNumber(valueUnder(root, /^proficiency$/i));
    if (base !== null && base > 0) play.proficiency = { base, ...(track ? { key: track.key } : {}) };

    const uses = new Uses({ traits, spellcast: play.spellcast });
    for (const trait of all(root, '[data-block="entries"] .atlas-sb-trait')) {
      const body = Array.from(trait.children).find((child) => child.classList.contains('atlas-sb-markdown'));
      if (body) addTextUses(body, textIn(trait, '.atlas-sb-trait-name').replace(/[.:]$/, '') || 'Ability', uses);
    }
    for (const block of all(root, '[data-block="text"]')) {
      const body = block.querySelector('.atlas-sb-markdown');
      if (body) addTextUses(body, textIn(block, '.atlas-sb-section-heading') || 'Ability', uses);
    }
    for (const table of tablesOf(root)) addTableUses(table, uses, (name) => (name === 'spellcast' ? play.spellcast : traits.get(name)));
    play.uses = uses.list;
    if (uses.keeps.length > 0) play.keeps = uses.keeps;
    const gear = gearIn ? findGear(root, gearIn, { traits, spellcast: play.spellcast }) : [];
    if (gear.length > 0) play.gear = gear;
    if (canRest(play)) play.rests = true;
    if (canDie(play)) play.deaths = true;
  }
  return play.tracks.length + play.bonuses.length + play.uses.length + (play.gear?.length ?? 0) > 0 ? play : undefined;
}
