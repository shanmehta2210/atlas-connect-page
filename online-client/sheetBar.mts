// online-client/sheetBar.mts
/**
 * The bar at the foot of the player's sheets: how their next roll goes (its side, as a phone has no right-click, whether
 * it is a reaction, and what is switched on for it with what that costs), what their last rolls bring the hero, a row for
 * each and taken with one tap, and a line for what could not be done. In a shadow root of its own, so the page and the
 * Obsidian tab share its one style.
 */
import type { AdvantageSide } from '../packages/atlas-host/src/sheets/sheets';
import { boonText, type CardBoon } from '../packages/atlas-host/src/sheets/cardPlay';
import type { RollOffer } from '../src/app/online/page/rollOffers';
import { styleRoot } from './cardView.mts';

export interface SheetBarNow {
  side: AdvantageSide | null;
  /** Whether the next roll is a reaction, which brings neither Hope nor Fear; null where the game tells no such rolls apart. */
  reaction: boolean | null;
  /** What the next roll adds and costs; empty for nothing. */
  added: string;
  /** What the hero has for a while from things used up. */
  boons: readonly CardBoon[];
  /** What the last rolls bring. */
  offers: readonly RollOffer[];
  /** The dice picked for an offer that rolls some again, by its id: their places in the roll. */
  picked: ReadonlyMap<string, ReadonlySet<number>>;
  /** Whether the next damage is a critical hit's; null while no roll was one. */
  critical: boolean | null;
  /** The damage of the attack with all that was rolled to it; empty for nothing to add up. */
  damage: string;
  message: string;
}

export interface SheetBarActions {
  side(side: AdvantageSide | null): void;
  reaction(): void;
  /** Switches off what the next roll adds. */
  clear(): void;
  /** A bonus for a while is over. */
  drop(boon: CardBoon): void;
  /** Takes an offer, by the button tapped. */
  take(offer: RollOffer, button: number): void;
  /** Waves an offer away. */
  dismiss(offer: RollOffer): void;
  pick(offer: RollOffer, at: number): void;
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
/* What the rolls bring, in a list of its own that scrolls where the screen is small. */
.offers { display: grid; gap: 6px; max-height: min(32vh, 280px); overflow-y: auto; overscroll-behavior: contain; }
.offers:empty { display: none; }
/* The buttons stand beside the words where both fit on a line, else below them; the cross stays in the corner. */
.offer { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; box-sizing: border-box; min-height: 48px; padding: 6px 42px 6px 10px; border: 1px solid var(--accent, var(--interactive-accent)); border-radius: 10px; }
.offer > .words { flex: 1 1 auto; font-weight: 600; }
.offer .more { display: block; font-weight: 400; }
.offer > .ways { display: flex; flex-wrap: wrap; gap: 6px; }
.offer > .ways:empty { display: none; }
.offer button { text-align: start; line-height: 1.25; padding-block: 5px; }
.offer .away { position: absolute; top: 6px; inset-inline-end: 4px; width: 34px; min-height: 34px; padding: 0; border-color: transparent; color: var(--muted, var(--text-muted)); font-size: 18px; line-height: 1; text-align: center; }
/* What may be done after any roll stands back behind what this one brought. */
.offer.is-quiet { border-color: var(--border, var(--background-modifier-border)); }
.offer.is-quiet > .words { font-weight: 500; color: var(--muted, var(--text-muted)); }
.offer > .fold { min-height: 32px; padding: 0; border: 0; border-radius: 6px; background: none; }
.offer > .fold::after { content: ''; display: inline-block; width: 7px; height: 7px; margin-inline-start: 8px; border: solid currentColor; border-width: 0 2px 2px 0; transform: translateY(-3px) rotate(45deg); }
.offer > .fold[aria-expanded="true"]::after { transform: translateY(1px) rotate(225deg); }
.offer.is-quiet .take { border-color: var(--accent, var(--interactive-accent)); background: transparent; color: var(--accent, var(--text-accent)); font-weight: 600; }
.offer .die { min-width: 38px; padding: 0 6px; text-align: center; font-variant-numeric: tabular-nums; }
button:disabled { opacity: 0.45; cursor: default; }
.boons { display: flex; flex-wrap: wrap; gap: 6px; }
.boon { display: inline-flex; align-items: center; min-height: 30px; padding-inline-start: 11px; border: 1px solid var(--accent, var(--interactive-accent)); border-radius: 99px; font-size: 12px; font-weight: 600; }
.boon > button { min-height: 30px; padding: 0 10px 1px; border: 0; font-size: 16px; line-height: 1; }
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
  private readonly offers: HTMLElement;
  /** What the rows drawn say: they stay as they stand, under a finger on its way to one, until that changes. */
  private drawn = '';
  /** The rows the player opened, by their offer. */
  private readonly unfolded = new Set<string>();
  private readonly boons: HTMLElement;
  private boonsDrawn = '';
  private readonly criticalRow: HTMLElement;
  private readonly critical: HTMLButtonElement;
  private readonly damage: HTMLElement;
  private readonly addedRow: HTMLElement;
  private readonly added: HTMLElement;
  private readonly sides = new Map<AdvantageSide | null, HTMLButtonElement>();
  private readonly reaction: HTMLButtonElement;

  constructor(private readonly doc: Document, private readonly actions: SheetBarActions) {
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
    this.offers = el('offers');
    this.offers.setAttribute('aria-live', 'polite');
    this.offers.setAttribute('aria-label', 'What your roll brings');
    this.offers.setAttribute('role', 'group');
    this.boons = el('boons');
    this.boons.hidden = true;
    this.criticalRow = el('row');
    const hit = el('words');
    hit.textContent = 'Next damage roll';
    this.critical = button('Critical', () => actions.critical());
    this.criticalRow.append(hit, this.critical);
    this.damage = el('message');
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
    styleRoot(this.element.attachShadow({ mode: 'open' }), CSS, this.message, this.boons, this.offers, this.criticalRow, this.damage, this.addedRow, next);
  }

  private offer(offer: RollOffer, picked: ReadonlySet<number>): HTMLElement {
    const el = <K extends 'div' | 'span' | 'button'>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
      const element = this.doc.createElement(tag);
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
    const row = el('div', offer.quiet ? 'offer is-quiet' : 'offer');
    // What there is to choose from after any roll opens at a tap, so it takes one line and not half the screen.
    const folded = offer.quiet === true && offer.buttons.length + (offer.picks?.length ?? 0) > 1;
    const open = folded && this.unfolded.has(offer.id);
    const words = folded ? button('words fold', offer.label, () => {
      const now = words.getAttribute('aria-expanded') !== 'true';
      words.setAttribute('aria-expanded', String(now));
      ways.hidden = !now;
      if (now) this.unfolded.add(offer.id);
      else this.unfolded.delete(offer.id);
    }) : el('div', 'words', offer.label);
    if (folded) words.setAttribute('aria-expanded', String(open));
    if (offer.text) words.append(el('span', 'more', offer.text));
    const away = button('away', '\u00d7', () => this.actions.dismiss(offer));
    away.setAttribute('aria-label', `${offer.label}: not now`);
    const ways = el('div', 'ways');
    ways.hidden = folded && !open;
    const dice = (offer.picks ?? []).map(({ at, value }) => {
      const die = button('die', String(value), () => this.actions.pick(offer, at));
      die.setAttribute('aria-pressed', String(picked.has(at)));
      return die;
    });
    ways.append(...dice, ...offer.buttons.map(({ text }, index) => {
      const way = button('take', text, () => this.actions.take(offer, index));
      way.disabled = offer.picks !== undefined && picked.size === 0;
      return way;
    }));
    row.append(words, away, ways);
    return row;
  }

  /** Shows what there is to show; null hides the bar. */
  show(now: SheetBarNow | null): void {
    this.element.hidden = now === null;
    if (!now) return;
    this.message.textContent = now.message;
    this.message.hidden = !now.message;
    const picked = (offer: RollOffer): ReadonlySet<number> => now.picked.get(offer.id) ?? new Set();
    const drawn = JSON.stringify(now.offers.map((offer) => [offer, [...picked(offer)]]));
    if (drawn !== this.drawn) {
      this.drawn = drawn;
      this.offers.replaceChildren(...now.offers.map((offer) => this.offer(offer, picked(offer))));
    }
    const boons = JSON.stringify(now.boons);
    if (boons !== this.boonsDrawn) {
      this.boonsDrawn = boons;
      this.boons.hidden = now.boons.length === 0;
      this.boons.replaceChildren(...now.boons.map((boon) => {
        const chip = this.doc.createElement('span');
        chip.className = 'boon';
        const over = this.doc.createElement('button');
        over.type = 'button';
        over.textContent = '\u00d7';
        over.setAttribute('aria-label', `${boon.name}: over`);
        over.addEventListener('click', () => this.actions.drop(boon));
        chip.append(`${boon.name}: ${boonText(boon)}`, over);
        return chip;
      }));
    }
    this.criticalRow.hidden = now.critical === null;
    this.critical.setAttribute('aria-pressed', String(now.critical === true));
    this.damage.textContent = now.damage;
    this.damage.hidden = !now.damage;
    this.addedRow.hidden = !now.added;
    this.added.textContent = now.added ? `Next roll: ${now.added}` : '';
    for (const [side, button] of this.sides) button.setAttribute('aria-pressed', String(side === now.side));
    this.reaction.hidden = now.reaction === null;
    this.reaction.setAttribute('aria-pressed', String(now.reaction === true));
  }
}
