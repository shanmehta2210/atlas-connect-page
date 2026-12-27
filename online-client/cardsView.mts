// online-client/cardsView.mts
/**
 * A title card of the GM's (`PlayerScene.stage.cards`): the table goes black and its lines come up one by one while the
 * GM speaks, screen after screen, then the table is back; or its last screen stays until the GM takes it away. It plays
 * once for each card. A tap does not end it, since everyone is meant to be in it together, until all of it was read;
 * Escape always does, for this player. Text only, never markup.
 */
import { LINE_IN_MS, SCREEN_OUT_MS, screenTimes } from '../src/app/online/page/cardTimes';
import type { PlayerCards } from '../src/app/online/scene/sceneTypes';

export interface CardsViewOptions {
  panel: HTMLElement;
  /** Where the lines stand. */
  lines: HTMLElement;
}

export class CardsView {
  private known: number | null = null;
  private playing = false;
  /** All of it was read, and its last screen stays. */
  private read = false;
  private readonly timers = new Set<number>();

  constructor(private readonly options: CardsViewOptions) {
    const { panel } = options;
    panel.hidden = true;
    panel.addEventListener('click', () => { if (this.read) this.leave(); });
    panel.ownerDocument.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.playing) return;
      event.stopImmediatePropagation();
      this.leave();
    }, { capture: true });
  }

  update(cards: PlayerCards | undefined): void {
    if (!cards) {
      this.leave();
      return;
    }
    if (cards.id === this.known) return;
    this.known = cards.id;
    this.stopTimers();
    this.playing = true;
    this.read = false;
    const { panel } = this.options;
    panel.classList.remove('is-leaving');
    panel.hidden = false;
    this.screen(cards, 0);
  }

  private screen(cards: PlayerCards, at: number): void {
    const texts = cards.screens[at];
    const { lines } = this.options;
    lines.classList.remove('is-leaving');
    if (!texts) {
      this.leave();
      return;
    }
    const times = screenTimes(texts);
    const long = Math.max(...texts.map((text) => text.length)) > 90 || texts.length > 5;
    lines.classList.toggle('is-long', long);
    lines.replaceChildren(...texts.map((text, index) => {
      const line = lines.ownerDocument.createElement('p');
      line.textContent = text;
      line.style.animationDelay = `${times.lines[index]}ms`;
      line.style.animationDuration = `${LINE_IN_MS}ms`;
      return line;
    }));
    const last = at + 1 >= cards.screens.length;
    this.after(times.end, () => {
      if (last && cards.stays) {
        this.read = true;
        return;
      }
      if (last) {
        this.leave();
        return;
      }
      lines.classList.add('is-leaving');
      this.after(SCREEN_OUT_MS, () => this.screen(cards, at + 1));
    });
  }

  private leave(): void {
    if (!this.playing) return;
    this.playing = false;
    this.stopTimers();
    const { panel, lines } = this.options;
    panel.classList.add('is-leaving');
    this.after(SCREEN_OUT_MS, () => {
      panel.hidden = true;
      lines.replaceChildren();
    });
  }

  private after(ms: number, run: () => void): void {
    const timer = window.setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }

  private stopTimers(): void {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers.clear();
  }
}
