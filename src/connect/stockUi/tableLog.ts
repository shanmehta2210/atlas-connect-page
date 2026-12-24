/**
 * Connect's part in Atlas's Table log. What a player's hero does that no roll shows (an ability used, a potion drunk) is written there too, beside the notice
 * that passes; and a roll of the GM's own that players were not shown can be shown them after all, by a button on it. The log is Atlas's: its entries are rolls
 * kept in the map's store (`diceLog`), drawn by React in the store's order. A note is such an entry without dice, marked in the page by an attribute React does
 * not know, by which the style leaves out what only a roll has; the button is a child React does not know either, in the foot of an entry.
 */
import { setIcon, type App, type EventRef } from 'obsidian';
import type { TableNote } from '../../app/online/tools/SheetPlays';

const ATLAS_VIEW_TYPE = 'atlas-vtt';
const LIST = '.atlas-dice-roll-log__list';
const ENTRY = '.dice-log-entry';
const BUTTON = 'atlas-connect-show-roll';
/** Atlas draws what floats over every view in here, beside the views. */
const PORTAL = '.atlas-portal-host';
/** The card a roll is thrown on, in there: the newest is the only large one. */
const CARD = '.atlas-dice-roll:not(.atlas-dice-roll--compact, .atlas-dice-roll--leaving) .atlas-dice-roll__content';
const NOTE_ID = 'connect-note-';
/** The longest line a note may be: Atlas's log wraps it. */
const MAX_TEXT = 240;
export const SHOW_ROLL_LABEL = 'Show players';

/** The GM's own rolls players were not shown. */
export interface PrivateRolls {
  isPrivate(rollId: string): boolean;
  show(rollId: string): boolean;
}

interface LogState {
  mapPath?: unknown;
  diceLog?: ReadonlyArray<{ id?: unknown }>;
  addDiceLogEntry?(entry: unknown): void;
}
interface LogView {
  containerEl: HTMLElement;
  atlasStore: { getState(): LogState };
}

function isLogView(view: unknown): view is LogView {
  const store = (view as Partial<LogView> | null)?.atlasStore;
  return typeof store?.getState === 'function' && (view as Partial<LogView>).containerEl !== undefined;
}

export class TableLog {
  private readonly watched = new Map<LogView, MutationObserver>();
  private readonly portals = new WeakSet<Element>();
  /** The windows' portals, and their bodies, where one appears. */
  private readonly floating = new MutationObserver(() => this.later());
  private readonly bodies = new WeakSet<Element>();
  private readonly layout: EventRef;
  private frame: number | null = null;

  constructor(private readonly app: Pick<App, 'workspace'>, private readonly rolls: PrivateRolls) {
    this.layout = app.workspace.on('layout-change', () => this.watch());
    this.watch();
  }

  /** Writes the note in the log of the map it happened on, or of the first open one. */
  write(note: TableNote): void {
    const views = this.views();
    const view = views.find((each) => each.atlasStore.getState().mapPath === note.mapPath) ?? views[0];
    try {
      view?.atlasStore.getState().addDiceLogEntry?.({
        id: `${NOTE_ID}${crypto.randomUUID()}`, timestamp: Date.now(), formula: '0', rolls: [], modifiers: 0, total: 0,
        source: { type: 'statblock', tokenName: note.name, abilityName: note.text.slice(0, MAX_TEXT), ...(note.tokenId !== undefined ? { tokenId: note.tokenId } : {}) },
      });
    } catch (error) {
      console.error('[Atlas VTT Connect] The table log could not be written:', error);
    }
  }

  dispose(): void {
    this.app.workspace.offref(this.layout);
    if (this.frame !== null) window.cancelAnimationFrame(this.frame);
    for (const [view, observer] of this.watched) {
      observer.disconnect();
      view.containerEl.ownerDocument.querySelectorAll(`.${BUTTON}`).forEach((button) => button.remove());
    }
    this.watched.clear();
    this.floating.disconnect();
  }

  private views(): LogView[] {
    return this.app.workspace.getLeavesOfType(ATLAS_VIEW_TYPE).map(({ view }) => view as unknown).filter(isLogView);
  }

  private watch(): void {
    const open = this.views();
    for (const [view, observer] of this.watched) {
      if (open.includes(view)) continue;
      observer.disconnect();
      this.watched.delete(view);
    }
    for (const view of open) {
      if (this.watched.has(view)) continue;
      const observer = new MutationObserver(() => this.later());
      observer.observe(view.containerEl, { childList: true, subtree: true });
      this.watched.set(view, observer);
    }
    this.later();
  }

  /** Once for all that changes in a frame. */
  private later(): void {
    this.frame ??= window.requestAnimationFrame(() => {
      this.frame = null;
      for (const view of this.watched.keys()) {
        this.watchFloating(view.containerEl.ownerDocument.body);
        this.dress(view);
      }
      this.dressCards();
    });
  }

  private watchFloating(body: HTMLElement): void {
    if (!this.bodies.has(body)) this.floating.observe(body, { childList: true });
    this.bodies.add(body);
    for (const portal of body.querySelectorAll(`:scope > ${PORTAL}`)) {
      if (this.portals.has(portal)) continue;
      this.portals.add(portal);
      this.floating.observe(portal, { childList: true, subtree: true });
    }
  }

  private dress(view: LogView): void {
    const log = view.atlasStore.getState().diceLog ?? [];
    const list = view.containerEl.querySelector(LIST);
    if (!list) return;
    const rows = [...list.querySelectorAll<HTMLElement>(`:scope > ${ENTRY}`)];
    // The page is behind the store (or this Atlas keeps its log otherwise): which row is which roll is not known.
    if (rows.length !== log.length) return;
    rows.forEach((row, at) => {
      const { id } = log[at]!;
      row.toggleAttribute('data-connect-note', typeof id === 'string' && id.startsWith(NOTE_ID));
      const foot = row.querySelector<HTMLElement>('.dice-log-entry__footer');
      if (foot) this.offer(foot, id, false);
    });
  }

  /** The card is the window's, not a view's: it shows the latest roll of whichever view made it. */
  private dressCards(): void {
    const views = [...this.watched.keys()];
    for (const doc of new Set(views.map(({ containerEl }) => containerEl.ownerDocument))) {
      const card = doc.querySelector<HTMLElement>(CARD);
      const latest = views.filter(({ containerEl }) => containerEl.ownerDocument === doc).map(({ atlasStore }) => atlasStore.getState().diceLog?.[0]?.id);
      if (card) this.offer(card, latest.find((id) => this.isPrivate(id)), true);
    }
  }

  /** The button in `place` while players were not shown the roll `rollId`, and none once they were. */
  private offer(place: HTMLElement, rollId: unknown, named: boolean): void {
    const button = place.querySelector<HTMLButtonElement>(`.${BUTTON}`);
    const open = this.isPrivate(rollId) ? rollId : null;
    if (button && button.dataset.roll !== open) button.remove();
    if (open !== null && button?.dataset.roll !== open) place.append(this.button(open, named));
  }

  private isPrivate(rollId: unknown): rollId is string {
    return typeof rollId === 'string' && this.rolls.isPrivate(rollId);
  }

  private button(rollId: string, named: boolean): HTMLButtonElement {
    const button = createEl('button', { cls: named ? BUTTON : `btn btn--ghost btn--icon ${BUTTON}`, attr: { type: 'button', 'aria-label': SHOW_ROLL_LABEL, 'data-roll': rollId } });
    setIcon(button, 'eye');
    if (named) button.append(SHOW_ROLL_LABEL);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      this.rolls.show(rollId);
      button.remove();
      this.later();
    });
    return button;
  }
}
