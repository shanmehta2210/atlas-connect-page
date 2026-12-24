// online-client/cardLook.mts
/**
 * How Atlas's card looks on a player's screen: its tabs in one row that stays in sight, and for a hero with Hope and
 * Fear the parts used all the time gathered at the top, each value with a shape and a colour of its own. Atlas lays a
 * card out for a window twice as wide. Only rearranges and dresses what the card holds; `cardPlay.mts` makes it work.
 */
import { keptOf, payable, settle, type CardPlay, type CardState, type CardTrack } from '../packages/atlas-host/src/sheets/cardPlay';

// ── Icons ────────────────────────────────────────────────────────────────

/** Lucide icons (ISC licence, see the third-party notices), each as one path. */
const PATHS = {
  heart: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
  shield: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
  diamond: 'M2.7 10.3a2.41 2.41 0 0 0 0 3.41l7.59 7.59a2.41 2.41 0 0 0 3.41 0l7.59-7.59a2.41 2.41 0 0 0 0-3.41l-7.59-7.59a2.41 2.41 0 0 0-3.41 0Z',
  zap: 'M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z',
  swords: 'M14.5 17.5L3 6L3 3L6 3L17.5 14.5M13 19L19 13M16 16L20 20M19 21L21 19M14.5 6.5L18 3L21 3L21 6L17.5 9.5M5 14L9 18M7 17L4 20M3 19L5 21',
  layers: 'M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83zM2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17',
  sparkles: 'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0zM20 3v4M22 5h-4M4 17v2M5 18H3',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  backpack: 'M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8 10h8M8 18h8M8 22v-6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v6M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2',
  notes: 'M15 12h-5M15 8h-5M19 17V5a2 2 0 0 0-2-2H4M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3',
} as const;
export type LookIcon = keyof typeof PATHS;

const SVG = 'http://www.w3.org/2000/svg';

export function lookIcon(doc: Document, name: LookIcon): SVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'connect-icon');
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

/** The shape of each thing a hero counts; other tracks keep plain boxes. */
const SHAPES: Partial<Record<NonNullable<CardTrack['of']>, LookIcon>> = { hope: 'diamond', hp: 'heart', stress: 'zap', armor: 'shield' };
export const shapeOf = (track: CardTrack): LookIcon | null => (track.of ? SHAPES[track.of] ?? null : null);

/** The icon a tab gets by its name; one with another name has none. */
const TAB_ICONS: ReadonlyArray<readonly [RegExp, LookIcon]> = [
  [/weapon|attack|combat|action|gear/i, 'swords'], [/card|domain|spell|vault/i, 'layers'], [/feature|class|abilit|trait/i, 'sparkles'],
  [/heritage|ancestr|communit|background|bond|connection/i, 'users'], [/item|inventor|equipment|pack|loot/i, 'backpack'], [/note|story|biograph|lore|description/i, 'notes'],
];

// ── Layout ───────────────────────────────────────────────────────────────

/** Where every tab's name is known, each gets its icon: one without among others would look broken. */
function dressTabs(root: HTMLElement): void {
  for (const list of root.querySelectorAll<HTMLElement>('[role="tablist"]')) {
    const tabs = [...list.querySelectorAll<HTMLElement>('[data-connect-tab]')];
    if (tabs.length === 0) continue;
    list.classList.add('connect-tabs');
    list.parentElement?.classList.add('connect-tabs-home');
    const icons = tabs.map((tab) => TAB_ICONS.find(([words]) => words.test(tab.textContent ?? ''))?.[1]);
    if (icons.every((icon) => icon !== undefined)) tabs.forEach((tab, index) => tab.prepend(lookIcon(tab.ownerDocument, icons[index]!)));
  }
}

const blockOf = (root: ParentNode, prop: string): HTMLElement | null => root.querySelector<HTMLElement>(`:scope > [data-prop="${prop}"]`);

/** Gathers what a hero's card says of them at its top, and puts the tracks that stand together into one panel. */
function dressHero(root: HTMLElement): void {
  const doc = root.ownerDocument;
  const columns = root.querySelector<HTMLElement>('.atlas-sb-columns');
  if (!columns) return;
  const head = root.querySelector<HTMLElement>('.atlas-sb-header__text');
  const line = blockOf(columns, 'class');
  const facts = [...columns.querySelectorAll<HTMLElement>(':scope > [data-block="row"]')].find((row) => row.querySelector('[data-prop="tier"]'));
  if (head) {
    head.closest('.atlas-sb-header')?.classList.add('connect-head');
    if (line) head.append(line);
    if (facts) head.append(facts);
  }
  let panel: HTMLElement | null = null;
  for (const block of [...columns.children] as HTMLElement[]) {
    if (block.dataset.block !== 'track' || !block.querySelector('[data-connect-track]')) {
      panel = null;
      continue;
    }
    if (!panel) {
      panel = doc.createElement('div');
      panel.className = 'atlas-sb-item connect-tracks';
      panel.dataset.block = 'tracks';
      block.before(panel);
    }
    panel.append(block);
  }
  // Numbers that are all rolled are buttons as a whole.
  for (const metric of columns.querySelectorAll<HTMLElement>('.atlas-sb-metric')) {
    const numbers = [...metric.querySelectorAll('.atlas-sb-metric__number')];
    if (numbers.length > 0 && numbers.every((number) => number.querySelectorAll('[data-connect-roll]').length === 1)) metric.classList.add('connect-rolls');
  }
}

export function dressCard(root: HTMLElement, play: CardPlay | undefined): void {
  dressTabs(root);
  if (play?.duality) dressHero(root);
}

// ── Damage ───────────────────────────────────────────────────────────────

export interface Thresholds {
  major: number;
  severe: number;
}

/** The hero's damage thresholds as their card shows them; null where it shows none. */
export function thresholdsOf(root: ParentNode): Thresholds | null {
  const read = (prop: string): number => Number.parseInt(root.querySelector(`.atlas-sb-metric__number[data-prop="${prop}"] .atlas-sb-metric__value`)?.textContent ?? '', 10);
  const [major, severe] = [read('major'), read('severe')];
  return major > 0 && severe > major ? { major, severe } : null;
}

/** How many Hit Points so much damage marks: 1 below Major, 2 from Major, 3 from Severe. */
export const marksOf = (damage: number, { major, severe }: Thresholds): number => (damage >= severe ? 3 : damage >= major ? 2 : damage > 0 ? 1 : 0);

const markWords = (count: number): string => (count === 0 ? 'no Hit Point' : `${count} Hit Point${count === 1 ? '' : 's'}`);
export const LAST_HIT_POINT = 'Your last Hit Point is marked: make a death move.';

/**
 * "Take damage", which opens a field for how much and says what it marks, with an Armor Slot and without. `take` gets
 * the values it makes of the tracks, and what there is to say of it.
 */
export function damageHelper(doc: Document, play: CardPlay, thresholds: Thresholds, take: (marks: Record<string, number>, says: string) => void): { element: HTMLElement; show(state: CardState | undefined): void } | null {
  const hp = play.tracks.find((track) => track.of === 'hp' && !track.fixed);
  if (!hp) return null;
  const armor = play.tracks.find((track) => track.of === 'armor' && !track.fixed);
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
    const element = doc.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  };
  const button = (className: string, text = ''): HTMLButtonElement => {
    const element = el('button', className, text);
    element.type = 'button';
    return element;
  };
  let state: CardState | undefined;
  const element = el('div', 'connect-hit');
  const open = button('connect-use connect-hit-open', 'Take damage');
  const form = el('div', 'connect-hit-form');
  const label = el('label', 'connect-hit-label', 'Damage');
  const field = el('input', 'connect-hit-field');
  field.type = 'text';
  field.inputMode = 'numeric';
  field.maxLength = 4;
  field.autocomplete = 'off';
  label.append(field);
  const plain = button('connect-use');
  const armored = button('connect-use');
  form.append(label, plain, armored);
  const damage = (): number => Number.parseInt(field.value.replace(/\D/g, ''), 10) || 0;
  const shown = (visible: boolean): void => {
    form.hidden = !visible;
    open.hidden = visible;
  };
  const hit = (marks: number, slot: boolean): void => {
    const left = payable(hp, state);
    const settled = settle(play, state, [{ of: 'hp', amount: Math.min(marks, left) }, ...(slot ? [{ of: 'armor' as const, amount: 1 }] : [])], []);
    if ('refused' in settled) return;
    take(settled.marks, left > 0 && marks >= left ? LAST_HIT_POINT : '');
    field.value = '';
    shown(false);
    open.focus({ preventScroll: true });
  };
  const show = (now: CardState | undefined): void => {
    state = now;
    const marks = marksOf(damage(), thresholds);
    const slots = armor ? payable(armor, state) : 0;
    plain.textContent = marks === 0 ? 'How much?' : `Mark ${markWords(marks)}`;
    plain.disabled = marks === 0;
    armored.hidden = marks === 0 || slots === 0;
    armored.textContent = `With an Armor Slot: ${markWords(Math.max(0, marks - 1))}`;
  };
  open.addEventListener('click', () => {
    shown(true);
    show(state);
    field.focus({ preventScroll: true });
  });
  field.addEventListener('input', () => show(state));
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && damage() > 0) hit(marksOf(damage(), thresholds), false);
    else if (event.key === 'Escape') {
      // Closes the field, not the whole sheet.
      event.stopPropagation();
      shown(false);
      open.focus({ preventScroll: true });
    }
  });
  plain.addEventListener('click', () => hit(marksOf(damage(), thresholds), false));
  armored.addEventListener('click', () => hit(marksOf(damage(), thresholds) - 1, true));
  shown(false);
  element.append(open, form);
  return { element, show };
}

/** The few values a player looks for all the time, for the sheet's head once they are out of sight. */
export function vitalsOf(play: CardPlay, state: CardState | undefined): Array<{ icon: LookIcon; of: string; label: string; text: string }> {
  return play.tracks.flatMap((track) => {
    const icon = shapeOf(track);
    if (!icon) return [];
    const value = keptOf(track, state);
    return [{ icon, of: track.of!, label: `${track.label} ${value} of ${track.max}`, text: track.of === 'hp' || track.of === 'stress' ? `${value}/${track.max}` : String(value) }];
  });
}

// ── Style ────────────────────────────────────────────────────────────────

/** After Atlas's rules, which are very exact: hence the many `!important`s. */
export const LOOK_CSS = `
.connect-icon { display: block; flex: none; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.connect-tabs-home { scroll-margin-top: var(--sheet-head, 0px); }
.connect-tabs.connect-tabs {
  position: sticky; top: var(--sheet-head, 0px); z-index: 2; display: flex !important; flex-wrap: nowrap !important; gap: 0 !important; margin: 0 !important; padding: 0 !important;
  overflow-x: auto; overflow-y: hidden; scrollbar-width: none; background: var(--card, var(--background-primary, #fff));
}
.connect-tabs::-webkit-scrollbar { display: none; }
.connect-tabs.connect-tabs > .atlas-sb-tab.atlas-sb-tab {
  display: flex !important; flex: 1 0 auto !important; flex-direction: column; align-items: center; justify-content: center; gap: 3px; box-sizing: border-box; min-height: 44px; margin: 0 !important; padding: 6px 4px 5px !important;
  font-size: 11px !important; font-weight: 600 !important; letter-spacing: 0 !important; line-height: 1.2 !important; text-transform: none !important; white-space: nowrap;
}
[data-connect-duality] {
  --connect-hope: #c08408; --connect-hp: #dc4457; --connect-stress: #7c5cff; --connect-armor: #4f86b5;
}
[data-connect-duality] .atlas-sb-columns { columns: auto !important; }
[data-connect-duality] .atlas-sb-header + .atlas-sb-columns { margin-top: 12px !important; }
[data-connect-duality] .atlas-sb-columns > [data-block] + [data-block]:not([data-block="divider"]) { margin-top: 10px !important; }
[data-connect-duality] .atlas-sb-columns > [data-block] + [data-type="section"], [data-connect-duality] .atlas-sb-columns > [data-block] + [data-block="tabs"] { margin-top: 16px !important; }
.connect-head { align-items: center !important; gap: 12px !important; }
.connect-head > .atlas-sb-item[data-block="image"] { flex: 0 0 60px !important; width: 60px !important; min-width: 0 !important; margin-inline-end: 4px !important; }
.connect-head .atlas-token-portrait { width: 60px !important; height: 60px !important; max-width: none !important; }
.connect-head .atlas-sb-header__text { gap: 5px !important; }
.connect-head .atlas-sb-header__heading { flex-direction: row !important; flex-wrap: wrap; align-items: baseline; gap: 2px 8px !important; }
.connect-head .atlas-sb-heading { margin: 0 !important; font-size: 21px !important; line-height: 1.2 !important; }
.connect-head .atlas-sb-line { font-style: normal !important; line-height: 1.35; }
.connect-head .atlas-sb-row { display: flex !important; flex-wrap: wrap; gap: 4px !important; }
.connect-head .atlas-sb-row > .atlas-sb-item { margin: 0 !important; padding: 1px 8px; border-radius: 99px; background: color-mix(in oklch, var(--text-accent, #7c5cff) 10%, transparent); font-size: 12px; }
.connect-head .atlas-sb-row .atlas-sb-labelled--run-in { font-size: 12px !important; }
.connect-head .atlas-sb-row .atlas-sb-label { margin-right: 4px !important; font-weight: 500 !important; color: var(--text-muted, inherit) !important; }
.connect-tracks {
  display: grid !important; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 2px 8px; padding: 6px 6px 6px 12px;
  border: 1px solid var(--background-modifier-border, #8886); border-radius: 12px;
}
.connect-tracks > .atlas-sb-item, .connect-tracks .atlas-sb-track, .connect-tracks .atlas-sb-track-value { display: contents !important; }
.connect-tracks .atlas-sb-label { grid-column: 1; min-width: 0 !important; margin: 0 !important; font-size: 13px; font-weight: 600; white-space: nowrap; }
.connect-tracks .atlas-sb-track-boxes { grid-column: 2; }
.connect-tracks .connect-steps { grid-column: 3; }
.atlas-sb-track-boxes[data-connect-of] { display: flex !important; flex-wrap: wrap; gap: 0 !important; max-width: none !important; padding: 0 !important; }
.atlas-sb-track-boxes[data-connect-of] > .atlas-sb-track-box {
  position: relative; display: grid !important; place-items: center; width: 26px !important; height: 34px !important; padding: 0 !important; border: 0 !important; border-radius: 6px !important; background: transparent !important;
  color: var(--connect-shape) !important;
}
.atlas-sb-track-boxes[data-connect-of] > .atlas-sb-track-box::after { content: none !important; }
[data-connect-of="hope"], .connect-vital[data-of="hope"] { --connect-shape: var(--connect-hope, #c08408); }
[data-connect-of="hp"] { --connect-shape: var(--connect-hp, #dc4457); }
[data-connect-of="stress"] { --connect-shape: var(--connect-stress, #7c5cff); }
[data-connect-of="armor"] { --connect-shape: var(--connect-armor, #4f86b5); }
.atlas-sb-track-box > .connect-icon { width: 21px; height: 21px; stroke-width: 1.75; opacity: 0.55; transition: fill 120ms, opacity 120ms; }
.atlas-sb-track-box.is-marked > .connect-icon { fill: currentColor; opacity: 1; }
@media (prefers-reduced-motion: reduce) { .atlas-sb-track-box > .connect-icon { transition: none; } }
.connect-steps { display: inline-flex; flex: none; border: 1px solid var(--background-modifier-border, #8886); border-radius: 9px; }
.connect-steps > .connect-step { width: 32px; height: 30px; border: 0; border-radius: 8px; }
.connect-steps > .connect-step + .connect-step { border-left: 1px solid var(--background-modifier-border, #8886); border-radius: 0 8px 8px 0; }
.connect-steps > .connect-step::after { inset: -3px 0; }
@media (hover: hover) { .connect-step:not(:disabled):hover { background: color-mix(in oklch, var(--text-accent, #7c5cff) 12%, transparent); } }
[data-connect-duality] .atlas-sb-metric { gap: 6px !important; padding: 8px !important; border-radius: 12px !important; }
[data-connect-duality] .atlas-sb-metric__heading { display: none !important; }
[data-connect-duality] .atlas-sb-metric__value { font-size: 20px !important; }
.connect-marks { color: var(--text-muted, inherit); font-size: 11px; line-height: 1.2; }
.connect-rolls.connect-rolls { padding: 0 !important; border: 0 !important; }
.connect-rolls .atlas-sb-metric__numbers { gap: 6px; }
.connect-rolls .atlas-sb-metric__number.atlas-sb-metric__number {
  position: relative; padding: 6px 0 !important; border: 1px solid var(--background-modifier-border, #8886) !important; border-radius: 10px; transition: background-color 100ms;
}
.connect-rolls .atlas-sb-metric__number .is-connect-roll { background: transparent !important; text-decoration: none !important; border: 0 !important; }
.connect-rolls .atlas-sb-metric__number .is-connect-roll::after { content: ''; position: absolute; inset: 0; border-radius: 10px; }
@media (hover: hover) { .connect-rolls .atlas-sb-metric__number:hover { border-color: var(--text-accent, #7c5cff) !important; background: color-mix(in oklch, var(--text-accent, #7c5cff) 10%, transparent); } }
.connect-rolls .atlas-sb-metric__number:active { background: color-mix(in oklch, var(--text-accent, #7c5cff) 22%, transparent); }
.connect-hit { padding-top: 8px; border-top: 1px solid var(--background-modifier-border, #8886); }
.connect-hit-open.connect-use { width: 100%; min-height: 30px; align-items: center; padding: 3px 12px; border-color: transparent; background: transparent; }
.connect-hit-form { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.connect-hit-form > .connect-use { flex: 1 1 auto; align-items: center; }
.connect-hit-form > .connect-use:disabled { border-style: dashed; background: transparent; color: var(--text-muted, inherit); cursor: default; }
.connect-hit-label { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; }
.connect-hit-field {
  box-sizing: border-box; width: 64px !important; height: 36px !important; margin: 0; padding: 0 8px !important; border: 1px solid var(--background-modifier-border, #8886) !important; border-radius: 8px !important;
  background: transparent !important; color: var(--text-normal, inherit) !important; font: inherit; font-size: 16px !important; font-variant-numeric: tabular-nums; text-align: center;
}
.connect-hit-field:focus-visible { border-color: var(--text-accent, #7c5cff) !important; outline: 2px solid color-mix(in oklch, var(--text-accent, #7c5cff) 40%, transparent); }
`;
