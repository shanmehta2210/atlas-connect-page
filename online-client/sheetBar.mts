// online-client/sheetBar.mts
/**
 * The bar at the foot of the player's sheets: how their next roll goes (its side, as a phone has no right-click, whether
 * it is a reaction, and what is switched on for it with what that costs), what the last roll brings the hero, taken with one tap, and a line
 * for what could not be done. In a shadow root of its own, so the page and the Obsidian tab share its one style.
 */
import type { AdvantageSide } from '../packages/atlas-host/src/sheets/sheets';
import { styleRoot } from './cardView.mts';

export interface SheetBarNow {
  side: AdvantageSide | null;
  /** Whether the next roll is a reaction, which brings neither Hope nor Fear; null where the game tells no such rolls apart. */
  reaction: boolean | null;
  /** What the next roll adds and costs; empty for nothing. */
  added: string;
  /** What the last roll came with and what that brings; null for nothing. */
  gain: { label: string; text: string } | null;
  /** Whether the next damage is a critical hit's; null while no roll was one. */
  critical: boolean | null;
  message: string;
}

export interface SheetBarActions {
  side(side: AdvantageSide | null): void;
  reaction(): void;
  /** Switches off what the next roll adds. */
  clear(): void;
  gain(): void;
  critical(): void;
}

const SIDES: ReadonlyArray<readonly [AdvantageSide | null, string]> = [['disadvantage', 'Disadvantage'], [null, 'Normal'], ['advantage', 'Advantage']];

const CSS = `
:host {
  /* The drawer's padding: what sticks to its edge would stop there. */
  --foot: max(var(--inset, 8px), env(safe-area-inset-bottom));
  position: sticky; bottom: calc(-1 * var(--foot)); z-index: 1; box-sizing: border-box; display: grid; gap: 6px;
  margin: 0 calc(-1 * var(--inset, 8px)) calc(-1 * var(--foot));
  padding: 8px var(--inset, 8px) max(8px, env(safe-area-inset-bottom)); border-top: 1px solid var(--border, var(--background-modifier-border));
  background: var(--card, var(--background-primary)); color: var(--text, var(--text-normal)); font-size: 13px; line-height: 1.35;
}
:host([hidden]), [hidden] { display: none !important; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.words { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.message { color: var(--text, var(--text-normal)); font-weight: 600; }
button {
  appearance: none; -webkit-appearance: none; box-sizing: border-box; min-height: 34px; margin: 0; padding: 0 12px; border: 1px solid var(--border, var(--background-modifier-border));
  border-radius: 8px; box-shadow: none; background: transparent; color: inherit; font: inherit; font-weight: 600; cursor: pointer; touch-action: manipulation;
}
button:focus-visible { outline: 2px solid var(--accent, var(--interactive-accent)); outline-offset: 1px; }
button[aria-pressed="true"], .take { border-color: var(--accent, var(--interactive-accent)); background: var(--accent, var(--interactive-accent)); color: #fff; }
.next { display: flex; gap: 10px; }
.sides { flex: 1; display: flex; gap: 4px; min-width: 0; }
.next button { padding: 0 6px; font-weight: 500; }
/* By the length of their words: four of them fit the narrowest phone. */
.sides button { flex: 1 1 auto; }
@media (max-width: 350px) { .next, .sides { gap: 3px; } .next button { padding: 0 3px; } }
`;

export class SheetBar {
  readonly element: HTMLElement;
  private readonly message: HTMLElement;
  private readonly gainRow: HTMLElement;
  private readonly gainLabel: HTMLElement;
  private readonly gain: HTMLButtonElement;
  private readonly critical: HTMLButtonElement;
  private readonly addedRow: HTMLElement;
  private readonly added: HTMLElement;
  private readonly sides = new Map<AdvantageSide | null, HTMLButtonElement>();
  private readonly reaction: HTMLButtonElement;

  constructor(doc: Document, actions: SheetBarActions) {
    const el = (className: string): HTMLElement => {
      const element = doc.createElement('div');
      element.className = className;
      return element;
    };
    const button = (text: string, run: () => void): HTMLButtonElement => {
      const element = doc.createElement('button');
      element.type = 'button';
      element.textContent = text;
      element.addEventListener('click', run);
      return element;
    };
    this.element = el('sheet-bar');
    this.element.hidden = true;
    // Always there, even empty: a region that appears with its content goes unheard by screen readers.
    this.message = el('message');
    this.message.setAttribute('role', 'status');
    this.gainRow = el('row');
    this.gainLabel = el('words');
    this.gain = button('', () => actions.gain());
    this.gain.className = 'take';
    this.critical = button('Critical damage', () => actions.critical());
    this.gainRow.append(this.gainLabel, this.gain, this.critical);
    this.addedRow = el('row');
    this.added = el('words');
    this.addedRow.append(this.added, button('Clear', () => actions.clear()));
    const sides = el('sides');
    sides.setAttribute('role', 'group');
    sides.setAttribute('aria-label', 'Next roll');
    for (const [side, name] of SIDES) {
      const choice = button(name, () => actions.side(side));
      this.sides.set(side, choice);
      sides.append(choice);
    }
    const next = el('next');
    this.reaction = button('Reaction', () => actions.reaction());
    this.reaction.setAttribute('aria-description', 'For a reaction roll');
    next.append(sides, this.reaction);
    styleRoot(this.element.attachShadow({ mode: 'open' }), CSS, this.message, this.gainRow, this.addedRow, next);
  }

  /** Shows what there is to show; null hides the bar. */
  show(now: SheetBarNow | null): void {
    this.element.hidden = now === null;
    if (!now) return;
    this.message.textContent = now.message;
    this.message.hidden = !now.message;
    this.gainRow.hidden = !now.gain && now.critical === null;
    this.gainLabel.textContent = now.gain?.label ?? 'Critical success';
    this.gain.hidden = !now.gain;
    this.gain.textContent = now.gain?.text ?? '';
    this.critical.hidden = now.critical === null;
    this.critical.setAttribute('aria-pressed', String(now.critical === true));
    this.addedRow.hidden = !now.added;
    this.added.textContent = now.added ? `Next roll: ${now.added}` : '';
    for (const [side, button] of this.sides) button.setAttribute('aria-pressed', String(side === now.side));
    this.reaction.hidden = now.reaction === null;
    this.reaction.setAttribute('aria-pressed', String(now.reaction === true));
  }
}
