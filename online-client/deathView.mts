// online-client/deathView.mts
/**
 * The death move of the player's own hero, over the table: as their last Hit Point is marked the page darkens and holds
 * out the three moves by their names. One is picked, then made with a second tap, since it cannot be taken back;
 * "Not now" leaves the choice in the sheet's bar, for a Hit Point marked by a slip of the finger. The GM's side rolls it.
 */
import { DEATH_MOVES, deathMoveName, type DeathMove, type DeathPlay } from '../packages/atlas-host/src/sheets/deathMoves';
import type { CardState } from '../packages/atlas-host/src/sheets/cardPlay';

/** A hero of the player's whose Hit Points are all marked. */
export interface Dying {
  tokenId: string;
  name: string;
  state: CardState;
}

export interface DeathViewOptions {
  panel: HTMLElement;
  /** Sends what the player chose; false when it could not be sent. */
  ask(tokenId: string, play: DeathPlay): boolean;
  /** Everybody is watching a death move just now: nothing comes over it. */
  busy(): boolean;
}

/** A last Hit Point taken back at once was a slip, and nothing darkens for it. */
export const DEATH_WAIT_MS = 900;
/** How long the GM's side has to answer before the moves can be tapped again. */
const ANSWER_MS = 5_000;

const keyOf = ({ tokenId, state }: Dying): string => `${tokenId}/${state.death?.move ?? ''}`;

export class DeathView {
  private dying: readonly Dying[] = [];
  /** The heroes whose choice was put off. */
  private readonly later = new Set<string>();
  /** Since when each stands where they stand. */
  private readonly since = new Map<string, number>();
  private picked: DeathMove | null = null;
  private sent = false;
  private drawn = '';
  private timer: number | undefined;
  private answer: number | undefined;

  constructor(private readonly options: DeathViewOptions) {
    const { panel } = options;
    panel.hidden = true;
    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      this.putOff();
    });
  }

  update(dying: readonly Dying[], now = Date.now()): void {
    this.dying = dying;
    const here = dying.map((each) => ({ id: each.tokenId, key: keyOf(each) }));
    for (const key of [...this.since.keys()]) if (!here.some((each) => each.key === key)) this.since.delete(key);
    for (const id of [...this.later]) if (!here.some((each) => each.id === id)) this.later.delete(id);
    for (const { key } of here) if (!this.since.has(key)) this.since.set(key, now);
    this.show(now);
  }

  /** The player asks for it from their sheet, or what everybody watched is over. */
  open(tokenId?: string): void {
    if (tokenId !== undefined) this.later.delete(tokenId);
    this.show(tokenId === undefined ? Date.now() : Infinity);
  }

  private show(now = Date.now()): void {
    window.clearTimeout(this.timer);
    const next = this.dying.find(({ tokenId, state: { death } }) => death !== undefined && death.move === undefined && !this.later.has(tokenId));
    if (!next || this.options.busy()) {
      this.hide();
      return;
    }
    const wait = (this.since.get(keyOf(next)) ?? now) + DEATH_WAIT_MS - now;
    if (wait > 0) {
      this.timer = window.setTimeout(() => this.show(), wait);
      return;
    }
    if (next.tokenId === this.drawn) return;
    this.drawn = next.tokenId;
    this.settled();
    this.picked = null;
    this.draw(next);
  }

  private hide(): void {
    this.drawn = '';
    this.settled();
    this.options.panel.hidden = true;
    this.options.panel.replaceChildren();
  }

  private putOff(): void {
    for (const { tokenId } of this.dying) this.later.add(tokenId);
    this.hide();
  }

  private settled(): void {
    window.clearTimeout(this.answer);
    this.sent = false;
  }

  private send(dying: Dying, play: DeathPlay): void {
    if (this.sent || !this.options.ask(dying.tokenId, play)) return;
    this.sent = true;
    this.options.panel.classList.add('is-sent');
    // Refused, or lost on its way: the sheet says why, and the choice is there again.
    this.answer = window.setTimeout(() => {
      this.sent = false;
      this.options.panel.classList.remove('is-sent');
    }, ANSWER_MS);
  }

  private draw(dying: Dying): void {
    const { panel } = this.options;
    const doc = panel.ownerDocument;
    const button = (className: string, text: string, run: () => void): HTMLButtonElement => {
      const element = doc.createElement('button');
      element.type = 'button';
      element.className = className;
      element.textContent = text;
      element.addEventListener('click', run);
      return element;
    };
    const box = (className: string): HTMLElement => Object.assign(doc.createElement('div'), { className });
    const title = Object.assign(doc.createElement('h2'), { className: 'death-title', textContent: `${dying.name || 'Your hero'} is at death\u2019s door`, tabIndex: -1 });
    const list = box('death-moves');
    const make = button('death-make', 'Confirm', () => { if (this.picked) this.send(dying, { kind: 'death', do: this.picked }); });
    // Its place is kept: nothing moves under the finger as a move is picked.
    make.disabled = true;
    for (const move of DEATH_MOVES) {
      const choice = button('death-move', deathMoveName(move), () => {
        this.picked = move;
        for (const other of list.children) other.setAttribute('aria-pressed', String(other === choice));
        make.disabled = false;
        make.setAttribute('aria-label', `Confirm: ${deathMoveName(move)}`);
        make.focus({ preventScroll: true });
        make.scrollIntoView?.({ block: 'nearest' });
      });
      choice.dataset.move = move;
      choice.setAttribute('aria-pressed', 'false');
      list.append(choice);
    }
    const answers = box('death-answers');
    answers.append(make, button('death-later', 'Not now', () => this.putOff()));
    const whole = box('death-box');
    whole.append(title, list, answers);
    panel.classList.remove('is-sent');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title.textContent ?? '');
    panel.replaceChildren(whole);
    panel.hidden = false;
    title.focus({ preventScroll: true });
  }
}
