// online-client/deathView.mts
/**
 * The death move of the player's own hero, over the table: as their last Hit Point is marked the page darkens and holds
 * out the three moves, each with what it does. One is picked, then made with a second tap, since it cannot be taken
 * back; "Not now" leaves the choice in the sheet's bar, for a Hit Point marked by a slip of the finger. After Risk It
 * All it asks how what is cleared is divided, once the dice have been seen. The GM's side rolls and settles it all.
 */
import { markedOf } from '../packages/atlas-host/src/sheets/cardDeath';
import { DEATH_MOVES, deathMoveName, type DeathMove, type DeathPlay } from '../packages/atlas-host/src/sheets/deathMoves';
import type { CardPlay, CardState } from '../packages/atlas-host/src/sheets/cardPlay';

/** A hero of the player's whose Hit Points are all marked. */
export interface Dying {
  tokenId: string;
  name: string;
  play: CardPlay;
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
/** How long the show everybody sees may take to begin on this page. */
export const FATE_WAIT_MS = 2_000;
/** How long the GM's side has to answer before the moves can be tapped again. */
const ANSWER_MS = 5_000;

const DOES: Readonly<Record<DeathMove, string>> = {
  blaze: 'Your hero dies, but not before one last action. Your GM agrees to it, and it critically succeeds.',
  avoid: 'Your hero drops unconscious and the situation gets worse. Your Hope Die says whether a scar stays.',
  risk: 'Roll Hope and Fear in front of everyone. Hope higher: you stay up and clear as much as the Hope Die shows. Fear higher: your hero dies.',
};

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
  private hp = 0;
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
    const waits = ({ state: { death } }: Dying): boolean => death !== undefined && (death.move === undefined || (death.left ?? 0) > 0);
    const next = this.dying.find((each) => waits(each) && !this.later.has(each.tokenId));
    if (!next || this.options.busy()) {
      this.hide();
      return;
    }
    // The dice are seen by everyone before anything here says how they fell.
    const wait = (this.since.get(keyOf(next)) ?? now) + (next.state.death!.move ? FATE_WAIT_MS : DEATH_WAIT_MS) - now;
    if (wait > 0) {
      this.timer = window.setTimeout(() => this.show(), wait);
      return;
    }
    const drawn = JSON.stringify([next.tokenId, next.state.death, next.state.death!.left ? markedOf(next.play, next.state) : null]);
    if (drawn === this.drawn) return;
    this.drawn = drawn;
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
    const { death } = dying.state;
    const doc = panel.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
      const element = doc.createElement(tag);
      element.className = className;
      element.textContent = text;
      return element;
    };
    const button = (className: string, text: string, run: () => void): HTMLButtonElement => {
      const element = el('button', className, text);
      element.type = 'button';
      element.addEventListener('click', run);
      return element;
    };
    const box = el('div', 'death-box');
    const title = el('h2', 'death-title', death?.left ? `Hope ${death.hope}: ${dying.name || 'your hero'} stays up` : `${dying.name || 'Your hero'} is at death\u2019s door`);
    box.append(title);
    if (death?.left) this.drawDivide(dying, death.left, box, el, button);
    else {
      box.append(el('p', 'death-about', 'Your last Hit Point is marked. Make a death move.'));
      const list = el('div', 'death-moves');
      const make = button('death-make', '', () => { if (this.picked) this.send(dying, { kind: 'death', do: this.picked }); });
      make.hidden = true;
      for (const move of DEATH_MOVES) {
        const choice = button('death-move', '', () => {
          this.picked = move;
          for (const other of list.children) other.setAttribute('aria-pressed', String(other === choice));
          make.hidden = false;
          make.textContent = deathMoveName(move);
          make.focus({ preventScroll: true });
          make.scrollIntoView?.({ block: 'nearest' });
        });
        choice.dataset.move = move;
        choice.setAttribute('aria-pressed', 'false');
        choice.append(el('strong', '', deathMoveName(move)), el('span', '', DOES[move]));
        list.append(choice);
      }
      const answers = el('div', 'death-answers');
      answers.append(make, button('death-later', 'Not now', () => this.putOff()));
      box.append(list, answers);
    }
    panel.classList.remove('is-sent');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title.textContent ?? '');
    panel.replaceChildren(box);
    panel.hidden = false;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }

  /** How much of what the Hope Die gave clears Hit Points; the rest clears Stress. */
  private drawDivide(dying: Dying, left: number, box: HTMLElement, el: <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => HTMLElementTagNameMap[K], button: (className: string, text: string, run: () => void) => HTMLButtonElement): void {
    const marked = markedOf(dying.play, dying.state);
    const [least, most] = [Math.max(0, left - marked.stress), Math.min(left, marked.hp)];
    this.hp = most;
    const says = el('p', 'death-split');
    const draw = (): void => {
      const stress = Math.min(left - this.hp, marked.stress);
      says.textContent = `${this.hp} Hit Point${this.hp === 1 ? '' : 's'}, ${stress} Stress`;
      less.disabled = this.hp <= least;
      more.disabled = this.hp >= most;
    };
    const less = button('death-step', '\u2212', () => { this.hp -= 1; draw(); });
    const more = button('death-step', '+', () => { this.hp += 1; draw(); });
    less.setAttribute('aria-label', 'Fewer hit points, more stress');
    more.setAttribute('aria-label', 'More hit points, less stress');
    says.setAttribute('role', 'status');
    const row = el('div', 'death-divide');
    row.append(less, says, more);
    const answers = el('div', 'death-answers');
    answers.append(button('death-make', 'Clear', () => this.send(dying, { kind: 'death', do: 'clear', hp: this.hp, stress: Math.min(left - this.hp, marked.stress) })), button('death-later', 'Not now', () => this.putOff()));
    box.append(el('p', 'death-about', `Clear ${left} between Hit Points and Stress, as you like.`), row, answers);
    draw();
  }
}
