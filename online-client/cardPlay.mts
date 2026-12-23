// online-client/cardPlay.mts
/**
 * What a player does on Atlas's card besides rolling its dice links: its boxes and numbers marked with a tap, a bonus
 * switched on for the next roll, the button beside an ability, its tabs. The GM's side marked those parts in the card's
 * markup (`cardPlays.ts`) and `cardPlay.ts` says what each does; here they become controls that show the values last
 * told (`show`). Without `actions` (a preview) the values are only shown. Also lays a wordy table out for the narrow
 * drawer, one box a row: Atlas cuts it into several tables side by side, made for a sheet twice as wide.
 */
import {
  keptOf, limitText, mostOf, settleUse, usedUp, useText, type CardBonus, type CardPlay, type CardState, type CardTrack, type CardUse,
} from '../packages/atlas-host/src/sheets/cardPlay';

/** What the card shows now. */
export interface CardNow {
  state?: CardState | undefined;
  /** The bonuses switched on for the next roll, by name. */
  armed: ReadonlySet<string>;
  /** Whether Experiences are paid for the hero's own way ("mark a Stress instead"). */
  boost: boolean;
  /** Whether the next damage is a critical hit's. */
  critical: boolean;
  /** The uses asked for and not answered yet, by id. */
  waiting: ReadonlySet<string>;
}

/** What a tap on the card asks for. */
export interface CardActions {
  mark(track: CardTrack, value: number): void;
  use(use: CardUse, amount: number): void;
  /** Gives back a use of an ability that is used up. */
  again(use: CardUse): void;
  arm(bonus: CardBonus): void;
  boost(): void;
}

const NOTHING: CardNow = { armed: new Set(), boost: false, critical: false, waiting: new Set() };

/** Runs `run` on a click, and on Enter and Space where the element is no button; a dice link inside does its own. */
function onTap(element: HTMLElement, run: () => void): void {
  element.tabIndex = 0;
  element.addEventListener('click', (event) => {
    const link = (event.target as Element | null)?.closest?.('[data-connect-roll]');
    if (!link || link === element || !element.contains(link)) run();
  });
  element.addEventListener('keydown', (event) => {
    if (event.target !== element || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    run();
  });
}

export class CardPlayView {
  private readonly doc: Document;
  private readonly parts: Array<(now: CardNow) => void> = [];
  private now: CardNow = NOTHING;

  constructor(root: HTMLElement, private readonly play: CardPlay, private readonly actions: CardActions | null) {
    this.doc = root.ownerDocument;
    if (play.duality) root.setAttribute('data-connect-duality', '');
    for (const element of root.querySelectorAll<HTMLElement>('[data-connect-track]')) this.track(element);
    for (const element of root.querySelectorAll<HTMLElement>('[data-connect-bonus]')) this.bonus(element);
    for (const element of root.querySelectorAll<HTMLElement>('[data-connect-uses]')) this.uses(element);
    for (const element of root.querySelectorAll<HTMLElement>('[data-connect-use]')) this.useLink(element);
    this.show(NOTHING);
  }

  show(now: CardNow): void {
    this.now = now;
    for (const part of this.parts) part(now);
  }

  private button(className: string, label?: string): HTMLButtonElement {
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.className = className;
    if (label !== undefined) button.setAttribute('aria-label', label);
    return button;
  }

  private span(className: string, text = ''): HTMLSpanElement {
    const span = this.doc.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  }

  private track(element: HTMLElement): void {
    const track = this.play.tracks.find((candidate) => candidate.key === element.dataset.connectTrack);
    if (!track) return;
    const { actions } = this;
    const mark = actions && !track.fixed ? (value: number): void => actions.mark(track, value) : null;
    if (element.classList.contains('atlas-sb-track-boxes')) this.boxes(element, track, mark);
    else this.numbers(element, track, mark);
  }

  /** A minus and a plus that move a value by one, and what greys them out at its ends. */
  private steps(track: CardTrack, mark: (value: number) => void): { less: HTMLButtonElement; more: HTMLButtonElement; show: (value: number) => void } {
    const step = (by: 1 | -1): HTMLButtonElement => {
      const button = this.button('connect-step', `${track.label}: one ${by > 0 ? 'more' : 'less'}`);
      button.textContent = by > 0 ? '+' : '\u2212';
      button.addEventListener('click', () => mark(Math.max(0, Math.min(track.max, keptOf(track, this.now.state) + by))));
      return button;
    };
    const less = step(-1);
    const more = step(1);
    return {
      less,
      more,
      show: (value) => {
        less.disabled = value <= 0;
        more.disabled = value >= track.max;
      },
    };
  }

  /**
   * A row of boxes, between a minus and a plus where it has more than one. As on Atlas's own sheet, a box marks up to
   * itself, and the last one marked takes itself back.
   */
  private boxes(element: HTMLElement, track: CardTrack, mark: ((value: number) => void) | null): void {
    const boxes = Array.from({ length: track.max }, (_, index) => {
      const box = mark ? this.button('atlas-sb-track-box', `${track.label} ${index + 1}`) : this.span('atlas-sb-track-box');
      if (mark) box.addEventListener('click', () => mark(keptOf(track, this.now.state) === index + 1 ? index : index + 1));
      return box;
    });
    element.replaceChildren(...boxes);
    if (mark) {
      element.classList.add('connect-live');
      element.setAttribute('role', 'group');
      for (const name of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow']) element.removeAttribute(name);
    }
    const steps = mark && track.max > 1 ? this.steps(track, mark) : null;
    if (steps) {
      element.before(steps.less);
      element.after(steps.more);
    }
    this.parts.push(({ state }) => {
      const value = keptOf(track, state);
      steps?.show(value);
      boxes.forEach((box, index) => {
        box.classList.toggle('is-marked', index < value);
        if (mark) box.setAttribute('aria-pressed', String(index < value));
      });
      if (mark) element.setAttribute('aria-label', `${track.label}: ${value} of ${track.max}`);
      else element.setAttribute('aria-valuenow', String(value));
    });
  }

  /** A bar with its numbers, or the numbers alone ("5 / 6"), between a minus and a plus. */
  private numbers(element: HTMLElement, track: CardTrack, mark: ((value: number) => void) | null): void {
    const meter = element.querySelector<HTMLElement>('[role="meter"]');
    const fill = element.querySelector<HTMLElement>('.atlas-sb-gauge-fill');
    const written = element.querySelector<HTMLElement>('.atlas-sb-gauge-value');
    // The number alone stands before its maximum, which has an element of its own.
    const current = written ? null : [...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE) ?? null;
    const steps = mark ? this.steps(track, mark) : null;
    if (steps && written) element.append(steps.less, steps.more);
    else if (steps) {
      const row = this.span('connect-count');
      element.replaceWith(row);
      row.append(steps.less, element, steps.more);
    }
    this.parts.push(({ state }) => {
      const value = keptOf(track, state);
      meter?.setAttribute('aria-valuenow', String(value));
      fill?.style.setProperty('--atlas-sb-gauge-share', String(track.max > 0 ? value / track.max : 0));
      if (written) written.textContent = `${value} / ${track.max}`;
      else if (current) current.textContent = String(value);
      steps?.show(value);
    });
  }

  /** A bonus for the next roll: its whole line is the switch. */
  private bonus(line: HTMLElement): void {
    const bonus = this.play.bonuses.find((candidate) => candidate.name === line.dataset.connectBonus);
    if (!bonus) return;
    // Atlas's own switch in it is only the look of one here.
    for (const inner of line.querySelectorAll('[role="switch"]')) {
      for (const name of ['role', 'tabindex', 'aria-checked', 'aria-label', 'aria-labelledby']) inner.removeAttribute(name);
      inner.setAttribute('aria-hidden', 'true');
    }
    const { actions } = this;
    if (!actions) return;
    // Each is a box of its own here, where Atlas writes them in one line with commas.
    const after = line.nextSibling;
    if (after?.nodeType === Node.TEXT_NODE && /^[\s,]*$/.test(after.nodeValue ?? '')) after.remove();
    line.setAttribute('role', 'switch');
    line.setAttribute('aria-label', `${bonus.name}, for the next roll`);
    onTap(line, () => actions.arm(bonus));
    this.parts.push(({ armed }) => line.setAttribute('aria-checked', String(armed.has(bonus.name))));
  }

  private uses(holder: HTMLElement): void {
    const uses = (holder.dataset.connectUses ?? '').split(' ').map((id) => this.play.uses.find((use) => use.id === id)).filter((use) => use !== undefined);
    if (this.actions) holder.replaceChildren(...uses.flatMap((use) => this.use(use, this.actions!)));
    else holder.remove();
  }

  /** The button of one use, after a stepper where the player picks how much it costs. */
  private use(use: CardUse, actions: CardActions): HTMLElement[] {
    const button = this.button('connect-use');
    const text = this.span('connect-use-text');
    const note = this.span('connect-use-note');
    button.append(text, note);
    let amount = 1;
    const picked = use.cost.some((price) => price.any) ? this.span('connect-pick') : null;
    const count = this.span('connect-pick-count');
    const step = (by: 1 | -1): HTMLButtonElement => {
      const stepper = this.button('connect-step', by > 0 ? 'One more' : 'One less');
      stepper.textContent = by > 0 ? '+' : '\u2212';
      stepper.addEventListener('click', () => {
        amount += by;
        show(this.now);
      });
      return stepper;
    };
    const steps = picked ? { less: step(-1), more: step(1) } : null;
    if (picked && steps) picked.append(steps.less, count, steps.more);
    button.addEventListener('click', () => {
      if (this.now.waiting.has(use.id)) return;
      if (use.experience !== undefined) actions.boost();
      else if (usedUp(use, this.now.state)) actions.again(use);
      else actions.use(use, amount);
    });
    const show = ({ state, waiting, boost, critical }: CardNow): void => {
      const most = mostOf(this.play, use, state);
      if (most !== null) amount = Math.max(1, Math.min(amount, most));
      count.textContent = String(amount);
      if (steps) {
        steps.less.disabled = amount <= 1;
        steps.more.disabled = amount >= (most ?? 1);
      }
      const used = usedUp(use, state);
      const does = useText(this.play, use, state, amount);
      const often = use.limit ? limitText(use.limit) : '';
      text.textContent = used ? 'Used' : `${does}${critical && use.damage && !use.damage.other ? ' \u00b7 critical' : ''}`;
      note.textContent = used ? `${often}, tap to take it back` : often;
      note.hidden = !often;
      button.classList.toggle('is-used', used);
      button.classList.toggle('is-short', !used && 'refused' in settleUse(this.play, use, state, amount));
      button.setAttribute('aria-busy', String(waiting.has(use.id)));
      if (use.experience !== undefined) button.setAttribute('aria-pressed', String(boost));
      button.setAttribute('aria-label', [`${use.name}: ${text.textContent}`, note.textContent].filter(Boolean).join(', '));
    };
    this.parts.push(show);
    return picked ? [picked, button] : [button];
  }

  /** A dice link in a text that stands for a button beside it. */
  private useLink(link: HTMLElement): void {
    const use = this.play.uses.find((candidate) => candidate.id === link.dataset.connectUse);
    const { actions } = this;
    if (!use || !actions) return;
    link.classList.add('is-connect-roll');
    link.setAttribute('role', 'button');
    onTap(link, () => {
      if (!this.now.waiting.has(use.id)) actions.use(use, 1);
    });
    this.parts.push(({ state }) => link.setAttribute('aria-label', `${use.name}: ${useText(this.play, use, state)}`));
  }
}

// ── Tabs ─────────────────────────────────────────────────────────────────

/** Makes the card's tabs open their panels; `open` remembers which, by the first tab of each row, for when the card is drawn anew. */
export function wireTabs(root: HTMLElement, open: Map<string, string>): void {
  for (const list of root.querySelectorAll<HTMLElement>('[role="tablist"]')) {
    const tabs = [...list.querySelectorAll<HTMLElement>('[data-connect-tab]')];
    const panels = [...root.querySelectorAll<HTMLElement>('[data-connect-panel]')].filter((panel) => tabs.some((tab) => tab.dataset.connectTab === panel.dataset.connectPanel));
    const row = tabs[0]?.dataset.connectTab;
    if (row === undefined) continue;
    const pick = (picked: HTMLElement): void => {
      open.set(row, picked.dataset.connectTab ?? row);
      for (const tab of tabs) {
        tab.setAttribute('aria-selected', String(tab === picked));
        tab.tabIndex = tab === picked ? 0 : -1;
      }
      for (const panel of panels) panel.hidden = panel.dataset.connectPanel !== picked.dataset.connectTab;
    };
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => pick(tab));
      tab.addEventListener('keydown', (event) => {
        const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (by === 0) return;
        event.preventDefault();
        const next = tabs[(index + by + tabs.length) % tabs.length]!;
        pick(next);
        next.focus({ preventScroll: true });
      });
    });
    pick(tabs.find((tab) => tab.dataset.connectTab === open.get(row)) ?? tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') ?? tabs[0]!);
  }
}

// ── Tables ───────────────────────────────────────────────────────────────

/** A cell longer than this is a text, no value. */
const LONG_CELL = 24;
const isValue = (text: string): boolean => /^[\s\d+\-\u2212/().,%]*$/.test(text);
const textOf = (cell: Element | undefined): string => cell?.textContent?.trim() ?? '';

/** Lays out the tables whose cells are words, one box a row with each cell under its heading; tables of values stay tables. */
export function layTables(root: HTMLElement): void {
  const doc = root.ownerDocument;
  const el = (tag: string, className: string, text?: string): HTMLElement => {
    const element = doc.createElement(tag);
    element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  for (const block of root.querySelectorAll<HTMLElement>('[data-block="scores"]')) {
    const table = block.querySelector<HTMLElement>('.atlas-sb-sheet-table');
    if (!table) continue;
    const headings: string[] = [];
    const rows: HTMLElement[][] = [];
    for (const cell of table.querySelectorAll<HTMLElement>('[data-table-row][data-table-col]')) {
      const row = Number(cell.dataset.tableRow);
      const column = Number(cell.dataset.tableCol);
      if (!(column >= 0 && column < 40 && row < 200)) continue;
      if (row < 0) headings[column] = textOf(cell);
      else (rows[row] ??= [])[column] = cell;
    }
    const texts = rows.flat().map(textOf).filter(Boolean);
    const columns = Math.max(0, ...rows.map((row) => row?.length ?? 0));
    if (texts.length === 0 || texts.every(isValue)) continue;
    if (columns > 1 && table.querySelectorAll('table').length < 2 && !texts.some((text) => text.length > LONG_CELL)) continue;
    const laid = el('div', columns > 1 ? 'connect-rows' : 'connect-list');
    if (columns === 1 && headings[0]) laid.append(el('div', 'connect-rows-heading', headings[0]));
    for (const row of rows) {
      const filled = [...(row ?? [])].map((cell, column) => ({ cell, column })).filter(({ cell }) => textOf(cell));
      if (filled.length === 0) continue;
      const box = el('div', 'connect-row');
      for (const { cell, column } of filled) {
        const part = el('div', column === 0 ? 'connect-row-name' : 'connect-row-part');
        const heading = headings[column];
        if (column > 0 && heading) part.append(el('span', 'connect-row-label', heading));
        const value = el('div', 'connect-row-value');
        value.append(...cell.childNodes);
        part.append(value);
        box.append(part);
      }
      laid.append(box);
    }
    table.replaceWith(laid);
  }
}

// ── Style ────────────────────────────────────────────────────────────────

/** Drawn in the card's shadow root after its own rules, in the colours the card has there. */
export const PLAY_CSS = `
[hidden] { display: none !important; }
.connect-use, .connect-step, .connect-live > .atlas-sb-track-box {
  appearance: none; -webkit-appearance: none; box-sizing: border-box; margin: 0; box-shadow: none; font: inherit; cursor: pointer;
  touch-action: manipulation; -webkit-tap-highlight-color: transparent; user-select: none; -webkit-user-select: none;
}
:is(.connect-use, .connect-step, .connect-live > .atlas-sb-track-box, [data-connect-bonus], [data-connect-tab], .is-connect-roll):focus-visible {
  outline: 2px solid var(--text-accent, #7c5cff) !important; outline-offset: 2px;
}
.atlas-sb-track-boxes.connect-live { gap: 6px !important; max-width: none !important; padding: 3px 0; }
.connect-live > .atlas-sb-track-box {
  position: relative; width: 20px !important; height: 20px !important; padding: 0 !important; border: 1.5px solid var(--text-muted, #888) !important;
  border-radius: 5px !important; background: transparent !important;
}
/* Room for a finger around each box. */
.connect-live > .atlas-sb-track-box::after { content: ''; position: absolute; inset: -10px -4px; }
.atlas-sb-track-box.is-marked { border-color: var(--text-accent, #7c5cff) !important; background: var(--text-accent, #7c5cff) !important; }
.connect-step {
  position: relative; display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px; padding: 0; border: 1px solid var(--background-modifier-border, #8886);
  border-radius: 8px; background: transparent; color: var(--text-normal, inherit); font-size: 18px; font-weight: 600; line-height: 1;
}
.connect-step::after { content: ''; position: absolute; inset: -5px -4px; }
.connect-step:disabled { opacity: 0.35; cursor: default; }
/* Around a row of boxes: the boxes go to a second line between them where there are too many for one. */
.atlas-sb-track-value > .connect-step { align-self: center; }
.atlas-sb-track-value > .connect-step:first-child { margin-inline-end: 9px; }
.atlas-sb-track-value > .connect-step:last-child { margin-inline-start: 9px; }
.atlas-sb-track-value > .connect-live { min-width: 0; align-self: center; }
.connect-count { display: inline-flex; align-items: center; gap: 9px; vertical-align: middle; }
[data-connect-tab] { cursor: pointer; padding-block: 8px !important; touch-action: manipulation; }
[data-connect-bonus][role="switch"] {
  display: flex !important; box-sizing: border-box; width: 100%; align-items: center; justify-content: space-between; gap: 8px !important; min-height: 40px; padding: 6px 10px;
  border: 1px solid var(--background-modifier-border, #8886); border-radius: 8px; cursor: pointer; touch-action: manipulation; user-select: none; -webkit-user-select: none;
}
[data-connect-bonus][role="switch"] + [data-connect-bonus][role="switch"] { margin-top: 6px; }
[data-connect-bonus][aria-checked="true"] { border-color: var(--text-accent, #7c5cff); background: color-mix(in oklch, var(--text-accent, #7c5cff) 14%, transparent); }
[data-connect-bonus][aria-checked="false"] .atlas-toggle__switch { border-color: var(--text-muted, #888) !important; background-color: transparent !important; }
[data-connect-bonus][aria-checked="false"] .atlas-toggle__thumb { background-color: var(--text-muted, #888) !important; }
[data-connect-bonus][aria-checked="true"] .atlas-toggle__switch { border-color: var(--text-accent, #7c5cff) !important; background-color: var(--text-accent, #7c5cff) !important; }
[data-connect-bonus][aria-checked="true"] .atlas-toggle__thumb { transform: translateX(12px) !important; }
[data-connect-uses] { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; font-style: normal; }
.connect-pick { display: inline-flex; align-items: center; gap: 4px; }
.connect-pick-count { min-width: 1.6em; text-align: center; font-weight: 700; font-variant-numeric: tabular-nums; }
.connect-use {
  display: inline-flex; flex-direction: column; justify-content: center; min-height: 36px; padding: 6px 12px; border: 1px solid color-mix(in oklch, var(--text-accent, #7c5cff) 45%, transparent);
  border-radius: 8px; background: color-mix(in oklch, var(--text-accent, #7c5cff) 12%, transparent); color: var(--text-accent, #7c5cff);
  font-size: var(--font-ui-small, 13px); font-weight: 600; line-height: 1.25; text-align: start; transition: background-color 100ms;
}
@media (hover: hover) { .connect-use:hover { background: color-mix(in oklch, var(--text-accent, #7c5cff) 20%, transparent); } }
.connect-use:active { background: color-mix(in oklch, var(--text-accent, #7c5cff) 30%, transparent); }
.connect-use-note { color: var(--text-muted, inherit); font-size: 11px; font-weight: 500; }
.connect-use.is-short, .connect-use.is-used { border-style: dashed; background: transparent; color: var(--text-muted, inherit); }
.connect-use[aria-busy="true"] { opacity: 0.6; }
.connect-use[aria-pressed="true"] { background: var(--text-accent, #7c5cff); color: var(--text-on-accent, #fff); }
.connect-rows, .connect-list { display: grid; gap: 8px; margin-top: 4px; font-size: var(--font-ui-small, 13px); line-height: 1.45; }
.connect-rows-heading, .connect-row-label { color: var(--text-muted, inherit); font-size: 11px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
.connect-rows > .connect-row { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--background-modifier-border, #8886); border-radius: 10px; }
.connect-list { gap: 0; }
.connect-list > .connect-row { padding: 6px 0; border-top: 1px solid var(--background-modifier-border, #8886); }
.connect-row-name, .connect-row-part, .connect-row-value { min-width: 0; overflow-wrap: break-word; }
.connect-rows .connect-row-name { font-size: var(--font-ui-medium, 15px); font-weight: 600; }
.connect-row-label { display: block; }
.connect-row-value > p { margin: 0; }
[data-connect-duality] .atlas-sb-entries { display: grid; gap: 8px; }
[data-connect-duality] .atlas-sb-entries > * { min-width: 0; margin-top: 0 !important; }
[data-connect-duality] .atlas-sb-entries > .atlas-sb-trait { padding: 10px 12px; border: 1px solid var(--background-modifier-border, #8886); border-radius: 10px; }
[data-connect-duality] .atlas-sb-entries > .atlas-sb-trait > .atlas-sb-trait-name { display: block; margin: 0 0 2px !important; font-size: var(--font-ui-medium, 15px); font-style: normal !important; font-weight: 600; }
/* A card's first line ("Codex, level 1") stands on its own. */
[data-connect-duality] .atlas-sb-trait > .atlas-sb-markdown > em:first-child { display: block; color: var(--text-muted, inherit); font-size: 12px; }
`;
