// online-client/sheetView.mts
/**
 * The player's sheets: a drawer with the tokens they control, each with its exact numbers and its stat block, where
 * an ability, a save, a skill or a roll in an action's text ("+5", "1d8 + 3", as Atlas's stat block links them) asks
 * the GM to roll it. As in Atlas, a click rolls, Shift-click rolls with advantage and Alt-click (Option) with
 * disadvantage, both at once cancel, and a right-click offers the three. Its button shows only while the player has
 * sheets. Text only, never markup: everything comes from the GM. Shared with the Obsidian scene tab.
 *
 * On Atlas's own card the player also marks boxes, switches Experiences on for their next roll and uses abilities
 * (`cardPlay.mts`, `SheetBar`). Each is a request: the GM keeps the values, and a tick shows at once and stays only if
 * the GM took it.
 */
import {
  ABILITY_NAMES, modifierOf, rollableName, textParts, withSheetState,
  type AdvantageSide, type PlayerSheet, type SheetRefused, type SheetRollRef, type SheetStateChange, type TokenSheet,
} from '../packages/atlas-host/src/sheets/sheets';
import {
  bonusesText, dealsDamage, isCheck, keptOf, payable, refusalText, settle, settleBonuses, settleUse, trackFor,
  type CardPlay, type CardState, type CardUse, type SheetPlay,
} from '../packages/atlas-host/src/sheets/cardPlay';
import { blazes } from '../packages/atlas-host/src/sheets/cardDeath';
import type { CardRest } from '../packages/atlas-host/src/sheets/restMoves';
import { dualityOutcome } from '../src/app/online/page/dualityRoll';
import { isRestOffer, placeOfOffer, restOffers } from '../src/app/online/page/restOffers';
import { deathOffers, isDeathOffer } from '../src/app/online/page/deathOffers';
import type { Dying } from './deathView.mts';
import { damageText, nothingText, rollOffers, withLanded, withPast, type LandedRoll, type RollOffer } from '../src/app/online/page/rollOffers';
import type { PlayerScene } from '../src/app/online/scene/sceneTypes';
import { conditionRows, type ConditionRow } from '../src/app/online/view/tokenHover';
import { toolIconUrl, type ToolIconName } from '../src/app/online/page/toolIcons';
import type { DiceLogEntry } from '../src/app/online/tools/toolMessages';
import { CardPlayView, layTables, wireTabs, type CardNow } from './cardPlay.mts';
import { dressCard, lookIcon, vitalsOf } from './cardLook.mts';
import { conditionBadge } from './hoverCardView.mts';
import { iconElement } from './icons.mts';
import { renderCard } from './cardView.mts';
import { SheetBar } from './sheetBar.mts';

export interface SheetViewOptions {
  panel: HTMLElement;
  /** Holds the sheet of the token picked. */
  body: HTMLElement;
  /** One button per token, shown with more than one. */
  tabs: HTMLElement;
  closeButton: HTMLButtonElement;
  toggleButton: HTMLButtonElement;
  /** Asks the GM to roll on the sheet of `tokenId`; false when it could not be sent. */
  onRoll(tokenId: string, roll: SheetRollRef): boolean;
  /** Asks the GM for something else on that sheet (a box marked, an ability used): the request's number, null when it could not be sent. Without it a card is only read and rolled from. */
  onPlay?(tokenId: string, play: SheetPlay): number | null;
  /** Heroes whose Hit Points are all marked, each time a sheet's values came. */
  onDying?(dying: readonly Dying[]): void;
  /** The player asks for the death move from their sheet. */
  onDeath?(tokenId: string): void;
  /** Whether this drawer's surface has the keyboard: inside Obsidian other panes' Escape must not close it. */
  active?: () => boolean;
  doc?: Document;
}

const signed = (value: number): string => (value >= 0 ? `+${value}` : String(value));

/** The side Shift (advantage) and Alt (disadvantage) ask for; both at once cancel (Atlas's `advantageSide`). */
export function advantageSide(shift: boolean, alt: boolean): AdvantageSide | null {
  if (shift === alt) return null;
  return shift ? 'advantage' : 'disadvantage';
}

/**
 * Whether advantage can change a roll: a bare bonus (added to the set's default roll) or a roll with a d20. The GM's
 * Atlas decides by the dice set's own rule, and rolls a roll it does not change as it is.
 */
export function mayHaveAdvantage(formula: string): boolean {
  return /^[+-]\d+$/.test(formula) || /(^|[^\d])d20(?!\d)/i.test(formula);
}

const MENU_CHOICES: ReadonlyArray<{ label: string; icon: ToolIconName; side: AdvantageSide | null }> = [
  { label: 'Roll', icon: 'dices', side: null },
  { label: 'Roll with advantage', icon: 'chevrons-up', side: 'advantage' },
  { label: 'Roll with disadvantage', icon: 'chevrons-down', side: 'disadvantage' },
];
const formatNumber = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1));

/** How long something asked of the GM may go unanswered before the sheet shows again what it last heard. */
const ANSWER_MS = 4000;
const MESSAGE_MS = 4000;
const NOT_SENT = "That couldn't be sent. Check your connection.";
const NOTHING_TO_GAIN = 'Nothing to gain right now.';
const STRESS_FULL = 'Stress is full: you are Vulnerable';
const REST_ALLOWED = 'Your GM allows the rest. Take your moves:';
const REST_DENIED = 'Your GM says: not now.';
const PICK_DICE_BELOW = 'Roll first, then pick the dice down here.';

/** What a player has going on one of their sheets, beside the values the GM keeps. */
interface Going {
  /** Ticks sent and not answered yet, which show at once; `kept`: numbers set beside an ability. */
  marks: Array<{ seq: number; values: Record<string, number>; kept?: Record<string, number> }>;
  /** Uses sent and not answered yet, by id. */
  waiting: Map<string, number>;
  /** For the next roll: the bonuses switched on, whether Experiences are paid for the hero's own way, and its side. */
  armed: Set<string>;
  boost: boolean;
  side: AdvantageSide | null;
  /** Whether the next roll is a reaction. */
  reacts: boolean;
  /** The player's own rolls that may still bring something, what of it was taken or waved away, and what is being taken, by its request. */
  landed: LandedRoll[];
  gone: Set<string>;
  taking: Map<number, string>;
  /** The dice picked to roll again, by the offer that does. */
  picked: Map<string, Set<number>>;
  /** Whether the next damage is a critical hit's; null while no roll was one. */
  critical: boolean | null;
  /** The change of the hero's gear that is on its way: the request, and the thing. */
  changing: { seq: number; item: string; timer: number } | null;
  /** A rest asked for that the player took back: its end is no answer of the GM's. */
  restBack: boolean;
  /** The open tab of each row of tabs. */
  tabs: Map<string, string>;
}

const sameCard = (a: TokenSheet, b: TokenSheet): boolean => {
  const text = ({ resources: _resources, state: _state, ...rest }: TokenSheet): string => JSON.stringify(rest);
  return text(a) === text(b);
};

export class SheetView {
  /** The player's sheets, as the GM last told. */
  entries: readonly TokenSheet[] = [];
  private picked: string | null = null;
  private open = false;
  private readonly listeners = new AbortController();
  /** The right-click menu of a roll, while it is open. */
  private menu: { element: HTMLElement; from: HTMLElement } | null = null;
  private readonly going = new Map<string, Going>();
  /** The controls of the card shown, where it has any. */
  private controls: CardPlayView | null = null;
  /** The token whose sheet is drawn. */
  private drawn: string | null = null;
  private readonly bar: SheetBar;
  private message = '';
  private messageTimer = 0;
  /** The head of the drawer: its title, and the hero's values once they are out of sight. */
  private readonly title: HTMLElement | null;
  private readonly titleText: string;
  private readonly vitals: HTMLElement;
  /** What the hero is under, as the map shows it on their token. */
  private readonly conditions: HTMLElement;
  private conditionsDrawn = '';
  /** The condition whose text is open, by its label. */
  private reading: string | null = null;
  private scene: PlayerScene | null = null;

  constructor(private readonly options: SheetViewOptions) {
    const { signal } = this.listeners;
    options.toggleButton.replaceChildren(iconElement(toolIconUrl('scroll-text')));
    options.toggleButton.hidden = true;
    options.panel.hidden = true;
    options.toggleButton.addEventListener('click', () => this.setOpen(!this.open), { signal });
    options.closeButton.addEventListener('click', () => this.close(), { signal });
    (options.doc ?? document).addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.open || this.options.active?.() === false) return;
      // The damage field closes itself, and the sheet stays.
      if ((event.composedPath()[0] as Element | undefined)?.classList?.contains('connect-hit-field')) return;
      event.stopImmediatePropagation();
      // Escape closes the roll menu first, as any menu.
      if (this.menu) this.closeMenu(true);
      else this.close();
    }, { capture: true, signal });
    (options.doc ?? document).addEventListener('pointerdown', (event) => {
      if (this.menu && !this.menu.element.contains(event.target as Node)) this.closeMenu(false);
    }, { capture: true, signal });
    options.panel.addEventListener('scroll', () => this.closeMenu(false), { capture: true, passive: true, signal });
    this.bar = new SheetBar(options.panel.ownerDocument, {
      side: (side) => this.change((going) => { going.side = side; }),
      reaction: () => this.change((going) => { going.reacts = !going.reacts; }),
      clear: () => this.change((going) => { going.armed.clear(); }),
      drop: (boon) => {
        const entry = this.current();
        if (entry) this.ask(entry.tokenId, { kind: 'drop', boon: boon.id });
      },
      take: (offer, button) => this.take(offer, button),
      dismiss: (offer) => {
        const entry = this.current();
        if (entry && isRestOffer(offer.id)) this.ask(entry.tokenId, { kind: 'rest', do: 'skip', at: placeOfOffer(offer.id) });
        else this.change((going) => { going.gone.add(offer.id); });
      },
      pick: (offer, at) => this.change((going) => {
        const picked = going.picked.get(offer.id) ?? new Set();
        if (!picked.delete(at)) picked.add(at);
        going.picked.set(offer.id, picked);
      }),
      critical: () => this.change((going) => { going.critical = !going.critical; }),
    });
    options.panel.append(this.bar.element);
    this.title = options.closeButton.parentElement?.querySelector('h2') ?? null;
    this.titleText = this.title?.textContent ?? '';
    this.vitals = this.el('div', 'sheet-vitals');
    this.vitals.hidden = true;
    this.title?.after(this.vitals);
    this.conditions = this.el('div', 'sheet-conditions');
    this.conditions.setAttribute('role', 'status');
    this.conditions.hidden = true;
    options.body.before(this.conditions);
    options.panel.addEventListener('scroll', () => this.showHead(), { passive: true, signal });
  }

  /** The player's sheets now (`token-sheets`); none hides the button and closes the drawer. */
  receive(entries: readonly TokenSheet[]): void {
    const before = this.entries;
    this.entries = entries;
    if (!entries.some((entry) => entry.tokenId === this.picked)) this.picked = entries[0]?.tokenId ?? null;
    this.options.toggleButton.hidden = entries.length === 0;
    if (entries.length === 0 && this.open) this.setOpen(false);
    // Where only values changed, the card stays as it stands: scrolled, its tab open, a finger on its way to a button.
    const same = this.controls !== null && before.length === entries.length && entries.every((entry, index) => sameCard(entry, before[index]!));
    // The sheet with the changed gear is there; one drawn before it may come first.
    const gearIn = (list: readonly TokenSheet[], tokenId: string): string => JSON.stringify(list.find((entry) => entry.tokenId === tokenId)?.card?.play?.gear);
    if (!same) for (const { tokenId } of entries) if (gearIn(before, tokenId) !== gearIn(entries, tokenId)) this.changed(this.goingOf(tokenId));
    if (same) this.showValues();
    else this.render();
    this.tellDying();
  }

  /** Whoever has no Hit Point left; what was waved away of an earlier time comes again the next. */
  private tellDying(): void {
    const dying: Dying[] = [];
    for (const entry of this.entries) {
      const play = entry.card?.play;
      const state = this.stateOf(entry);
      if (play && state.death) dying.push({ tokenId: entry.tokenId, name: entry.name ?? entry.sheet?.name ?? '', state });
      else for (const id of [...this.goingOf(entry.tokenId).gone]) if (isDeathOffer(id)) this.goingOf(entry.tokenId).gone.delete(id);
    }
    if (this.options.onPlay) this.options.onDying?.(dying);
  }

  private changed(going: Going): void {
    window.clearTimeout(going.changing?.timer);
    going.changing = null;
  }

  /** The scene the player sees: it says which conditions their tokens have. */
  receiveScene(scene: PlayerScene | null): void {
    this.scene = scene;
    this.showConditions();
  }

  /** The values of one of the sheets, alone; those of a request of this player answer it. */
  receiveState(change: SheetStateChange): void {
    const before = this.entries.find(({ tokenId }) => tokenId === change.tokenId)?.state?.rest;
    this.entries = withSheetState(this.entries, change);
    this.tellDying();
    if (change.seq !== undefined) this.settled(change.tokenId, (seq) => seq <= change.seq!, true);
    if (change.tokenId !== this.picked) return;
    this.heardOfRest(change.tokenId, before, change.state.rest);
    if (this.controls) this.showValues();
    else this.render();
  }

  /** The GM's answer to a rest asked for. */
  private heardOfRest(tokenId: string, before: CardRest | undefined, now: CardRest | undefined): void {
    const going = this.goingOf(tokenId);
    if (before && !before.granted && now?.granted) this.say(REST_ALLOWED);
    else if (before && !before.granted && !now && !going.restBack) this.say(REST_DENIED);
    if (!now) going.restBack = false;
  }

  /** The GM did not do what the player asked: what they saw at once goes back, and they read why. */
  receiveRefusal({ tokenId, refusal, seq }: SheetRefused): void {
    const going = this.goingOf(tokenId);
    if (seq !== undefined && going.changing?.seq === seq) this.changed(going);
    if (seq !== undefined) this.settled(tokenId, (sent) => sent === seq);
    this.say(refusalText(refusal));
  }

  /** The player's own roll, once its dice lie still: what it brings by the hero's sheet is offered, as the table would. */
  ownRoll(entry: DiceLogEntry): void {
    const { from } = entry;
    const sheet = this.entries.find(({ tokenId }) => tokenId === from?.tokenId) ?? this.current();
    const play = sheet?.card?.play;
    if (!sheet || !play) return;
    const going = this.goingOf(sheet.tokenId);
    going.landed = withLanded(play, going.landed, withPast(play, this.stateOf(sheet), entry));
    // A Hope taken for a roll is not there again when one of its dice was rolled anew.
    if (from?.again !== undefined && going.gone.has(`${from.again}/outcome`)) going.gone.add(`${entry.id}/outcome`);
    const outcome = dualityOutcome(entry.dice);
    // A critical attack always hits, and its damage is a critical hit's; after another such roll the player says so.
    if (outcome !== null) going.critical = outcome === 'critical' && !from?.reaction ? play.uses.some((use) => use.id === from?.use && use.roll?.attack === true) : null;
    const nothing = nothingText(play, this.stateOf(sheet), entry);
    if (nothing) this.say(nothing);
    else this.showValues();
  }

  /** What the game's own roll takes from the sheet, said in the dice tray; empty for nothing. */
  get addedText(): string {
    const entry = this.current();
    const play = entry?.card?.play;
    const going = entry ? this.going.get(entry.tokenId) : undefined;
    return play && going ? [bonusesText(play, [...going.armed], going.boost), going.reacts ? 'reaction roll' : ''].filter(Boolean).join(' · ') : '';
  }

  /** Rolls the game's own roll with what is switched on for it on the sheet (the dice tray's); null where nothing is. */
  rollAdded(modifier: number, side: AdvantageSide | null): boolean | null {
    const entry = this.current();
    if (!entry || !this.addedText) return null;
    return this.check(entry, this.stateOf(entry), side, false, (extra) => this.options.onRoll(entry.tokenId, { kind: 'plain', modifier, ...extra }));
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.options.panel.hidden = !open;
    this.options.toggleButton.setAttribute('aria-expanded', String(open));
    if (open) {
      this.render();
      this.options.closeButton.focus({ preventScroll: true });
    } else this.showValues();
  }

  dispose(): void {
    this.listeners.abort();
    this.vitals.remove();
    this.conditions.remove();
    window.clearTimeout(this.messageTimer);
    this.bar.element.remove();
  }

  // ── What the player has going ──────────────────────────────────────────

  private current(): TokenSheet | undefined {
    return this.entries.find((candidate) => candidate.tokenId === this.picked);
  }

  private goingOf(tokenId: string): Going {
    let going = this.going.get(tokenId);
    if (!going) {
      going = { marks: [], waiting: new Map(), armed: new Set(), boost: false, side: null, reacts: false, restBack: false, landed: [], gone: new Set(), taking: new Map(), picked: new Map(), critical: null, changing: null, tabs: new Map() };
      this.going.set(tokenId, going);
    }
    return going;
  }

  /** The values of a sheet as they are once the ticks on their way are done. */
  private stateOf(entry: TokenSheet): CardState {
    const sent = this.goingOf(entry.tokenId).marks;
    const marks = Object.assign({}, entry.state?.marks, ...sent.map(({ values }) => values)) as Record<string, number>;
    const kept = Object.assign({}, entry.state?.kept, ...sent.map((one) => one.kept)) as Record<string, number>;
    return { ...entry.state, marks, kept };
  }

  private change(how: (going: Going) => void): void {
    if (this.picked !== null) how(this.goingOf(this.picked));
    this.showValues();
  }

  private say(message: string): void {
    window.clearTimeout(this.messageTimer);
    this.message = message;
    if (message) this.messageTimer = window.setTimeout(() => this.say(''), MESSAGE_MS);
    this.showValues();
  }

  /** Requests that were answered, or never will be: nothing waits on them any more. `done`: the GM did as asked, and what was taken is gone. */
  private settled(tokenId: string, which: (seq: number) => boolean, done = false): void {
    const going = this.goingOf(tokenId);
    going.marks = going.marks.filter(({ seq }) => !which(seq));
    for (const [id, seq] of going.waiting) if (which(seq)) going.waiting.delete(id);
    for (const [seq, offer] of going.taking) {
      if (!which(seq)) continue;
      going.taking.delete(seq);
      // A move of a rest is done where the GM's side says so: the next rest has the same places.
      if (done && !isRestOffer(offer)) going.gone.add(offer);
    }
  }

  private ask(tokenId: string, play: SheetPlay): number | null {
    const sent = this.options.onPlay?.(tokenId, play) ?? null;
    if (sent === null) this.say(NOT_SENT);
    else {
      window.setTimeout(() => {
        if (this.listeners.signal.aborted) return;
        this.settled(tokenId, (seq) => seq === sent);
        this.showValues();
      }, ANSWER_MS);
    }
    return sent;
  }

  private mark(entry: TokenSheet, values: Record<string, number>): number | null {
    const seq = this.ask(entry.tokenId, { kind: 'mark', values });
    if (seq === null) return null;
    this.goingOf(entry.tokenId).marks.push({ seq, values });
    this.say('');
    return seq;
  }

  private keep(entry: TokenSheet, keep: string, value: number): void {
    const seq = this.ask(entry.tokenId, { kind: 'keep', keep, value });
    if (seq === null) return;
    this.goingOf(entry.tokenId).marks.push({ seq, values: {}, kept: { [keep]: value } });
    this.say('');
  }

  /** Asks for a change of the hero's gear; its buttons rest until the sheet with it is there. */
  private gear(tokenId: string, item: string, play: Extract<SheetPlay, { kind: 'gear' }>): void {
    const seq = this.ask(tokenId, play);
    if (seq === null) return;
    const going = this.goingOf(tokenId);
    const over = (): void => {
      if (going.changing?.seq !== seq) return;
      going.changing = null;
      this.showValues();
    };
    going.changing = { seq, item, timer: window.setTimeout(over, 5000) };
    this.say('');
  }

  /** `offer`: the use is one the last roll brought, with the roll it is for and the dice picked of it. */
  private use(entry: TokenSheet, play: CardPlay, use: CardUse, amount: number, offer?: { id: string; roll?: string; dice?: number[] }): void {
    const going = this.goingOf(entry.tokenId);
    // Which dice go again is picked where they lie: in the row the roll put into the bar.
    if ((use.again?.of === 'either' || use.again?.of === 'damage') && !offer?.dice?.length) {
      this.say(PICK_DICE_BELOW);
      return;
    }
    const state = this.stateOf(entry);
    const settled = settleUse(play, use, state, amount);
    if ('refused' in settled) {
      this.say(refusalText(settled.refused));
      return;
    }
    // A Hope with all six kept, a Stress cleared where none is marked: said, as nothing on the sheet would move.
    const kept = play.tracks.every((track) => (settled.marks[track.key] ?? keptOf(track, state)) === keptOf(track, state));
    if (kept && use.gain.length > 0 && use.cost.length === 0 && !use.roll && !use.damage && !use.limit && !use.advantage && !use.calms && !use.gain.some((gain) => gain.dice)) {
      this.say(NOTHING_TO_GAIN);
      return;
    }
    const deals = dealsDamage(use);
    // A die added to the damage of a critical hit is one of its dice.
    const added = use.damage !== undefined && !use.damage.other && !deals && !use.chain && going.landed.some((roll) => roll.from?.critical);
    const critical = ((going.critical === true || blazes(state)) && deals) || added;
    const send = (extra: Pick<SheetRollRef, 'side' | 'with' | 'reaction'>): boolean => {
      const seq = this.ask(entry.tokenId, {
        kind: 'use', use: use.id, ...(use.cost.some((price) => price.any) ? { amount } : {}), ...extra, ...(critical ? { critical: true as const } : {}),
        ...(offer?.roll !== undefined ? { roll: offer.roll } : {}), ...(offer?.dice ? { dice: offer.dice } : {}),
      });
      if (seq === null) return false;
      going.waiting.set(use.id, seq);
      if (offer) going.taking.set(seq, offer.id);
      if (critical && deals) going.critical = null;
      if (use.advantage) going.side = 'advantage';
      this.say('');
      return true;
    };
    if (use.roll) this.check(entry, { ...state, marks: { ...state.marks, ...settled.marks } }, null, use.roll.reaction === true, send);
    else send({});
  }

  /**
   * Sends a roll that takes what is switched on for the next one, and switches it off. What its Experiences cost is
   * settled by the GM; what cannot be paid is not even asked.
   */
  private check(entry: TokenSheet, state: CardState, side: AdvantageSide | null, reaction: boolean, send: (extra: Pick<SheetRollRef, 'side' | 'with' | 'reaction'>) => boolean): boolean {
    const play = entry.card?.play;
    const going = this.goingOf(entry.tokenId);
    const bonuses = [...going.armed];
    const settled = play && bonuses.length > 0 ? settleBonuses(play, bonuses, going.boost, state) : null;
    if (settled && 'refused' in settled) {
      this.say(refusalText(settled.refused));
      return false;
    }
    const chosen = side ?? going.side;
    const reacts = reaction || going.reacts;
    if (!send({
      ...(chosen ? { side: chosen } : {}), ...(settled ? { with: { bonuses, ...(going.boost ? { boost: true as const } : {}) } } : {}), ...(reacts ? { reaction: true } : {}),
    })) return false;
    if (settled) going.boost = false;
    going.armed.clear();
    going.side = null;
    going.reacts = false;
    going.landed = [];
    going.gone.clear();
    going.picked.clear();
    going.critical = null;
    this.showValues();
    return true;
  }

  /** A roll of the sheet: one that takes a side and Experiences goes with what is switched on for it. */
  private roll(tokenId: string, roll: SheetRollRef, side: AdvantageSide | null): void {
    const entry = this.entries.find((candidate) => candidate.tokenId === tokenId);
    const formula = roll.kind === 'card' && entry?.card?.play ? entry.card.rolls[roll.index]?.formula : undefined;
    if (entry && formula !== undefined && isCheck(formula)) {
      this.check(entry, this.stateOf(entry), side, false, (extra) => this.options.onRoll(tokenId, { ...roll, ...extra }) || (this.say(NOT_SENT), false));
    } else this.options.onRoll(tokenId, side ? { ...roll, side } : roll);
  }

  /** What the player's last rolls bring that was neither taken nor waved away. */
  private offersOf(entry: TokenSheet, play: CardPlay): RollOffer[] {
    const { landed, gone, taking } = this.goingOf(entry.tokenId);
    const being = new Set(taking.values());
    const state = this.stateOf(entry);
    return [...deathOffers(state), ...restOffers(play, state), ...rollOffers(play, state, landed)].filter(({ id }) => !gone.has(id) && !being.has(id));
  }

  private take(offer: RollOffer, button: number): void {
    const entry = this.current();
    const play = entry?.card?.play;
    const does = offer.buttons[button]?.does;
    if (!entry || !play || !does) return;
    const going = this.goingOf(entry.tokenId);
    if (does.kind === 'death') {
      this.options.onDeath?.(entry.tokenId);
      return;
    }
    if (does.kind === 'rest') {
      const { kind, ...how } = does;
      const seq = this.ask(entry.tokenId, { kind, do: 'move', ...how });
      if (seq !== null) going.taking.set(seq, offer.id);
      this.say('');
      return;
    }
    if (does.kind === 'settle') {
      const settled = settle(play, this.stateOf(entry), does.cost, does.gain);
      if ('refused' in settled) {
        this.say(refusalText(settled.refused));
        return;
      }
      const seq = this.mark(entry, settled.marks);
      if (seq !== null) going.taking.set(seq, offer.id);
      this.showValues();
      return;
    }
    const use = play.uses.find(({ id }) => id === does.use);
    const dice = does.dice ?? [...going.picked.get(offer.id) ?? []];
    if (use) this.use(entry, play, use, 1, { id: offer.id, ...(use.again ? { roll: offer.id.slice(0, offer.id.lastIndexOf('/')) } : {}), ...(dice.length > 0 ? { dice } : {}) });
  }

  /** The conditions of the hero shown, and that a full track of Stress makes them Vulnerable where the GM has not marked it. */
  private showConditions(): void {
    const entry = this.current();
    const rows: ConditionRow[] = entry && this.scene ? conditionRows(this.scene, entry.tokenId) : [];
    const play = entry?.card?.play;
    const stress = play?.duality ? trackFor(play, 'stress') : undefined;
    const full = entry !== undefined && stress !== undefined && stress.max > 0 && payable(stress, this.stateOf(entry)) === 0 && !rows.some(({ label }) => /^vulnerable\b/i.test(label));
    const drawn = JSON.stringify([rows, full, entry?.vulnerable]);
    if (drawn === this.conditionsDrawn) return;
    this.conditionsDrawn = drawn;
    this.conditions.hidden = rows.length === 0 && !full;
    const vulnerable = full ? entry?.vulnerable : undefined;
    this.conditions.replaceChildren(
      ...rows.map((row) => this.conditionChip('sheet-condition', [conditionBadge(this.options.body.ownerDocument, row), this.el('span', '', row.label)], row.label, row.text)),
      ...(full ? [this.conditionChip('sheet-condition is-hint', [STRESS_FULL], STRESS_FULL, vulnerable)] : []),
    );
    const read = [...rows, ...(full ? [{ label: STRESS_FULL, text: vulnerable }] : [])].find(({ label, text }) => label === this.reading && text);
    if (!read?.text) return;
    this.conditions.append(this.el('p', 'sheet-condition-text', read.text));
  }

  /** A condition on the sheet: a button that opens what it does, where the GM's note says so. */
  private conditionChip(cls: string, parts: Array<Node | string>, label: string, text: string | undefined): HTMLElement {
    const chip = this.el(text ? 'button' : 'span', cls);
    chip.append(...parts);
    if (!text) return chip;
    chip.setAttribute('type', 'button');
    chip.setAttribute('aria-expanded', String(this.reading === label));
    chip.addEventListener('click', () => {
      this.reading = this.reading === label ? null : label;
      this.conditionsDrawn = '';
      this.showConditions();
      [...this.conditions.querySelectorAll('button')].find(({ textContent }) => textContent === label)?.focus({ preventScroll: true });
    });
    return chip;
  }

  /** Shows the values and what is switched on, on the card as it stands, and the bar. */
  private showValues(): void {
    this.showConditions();
    const entry = this.current();
    const play = entry?.card?.play;
    if (!entry || !play || !this.options.onPlay) {
      this.bar.show(null);
      this.offering(false);
      return;
    }
    const going = this.goingOf(entry.tokenId);
    // A bonus the card no longer has cannot be added.
    for (const name of going.armed) if (!play.bonuses.some((bonus) => bonus.name === name)) going.armed.delete(name);
    const state = this.stateOf(entry);
    // In a Blaze of Glory all of the hero's damage is a critical hit's: there is nothing to switch on.
    const blaze = blazes(state);
    const now: CardNow = { state, armed: going.armed, boost: going.boost, critical: blaze || going.critical === true, waiting: new Set(going.waiting.keys()), changing: going.changing?.item ?? null };
    this.controls?.show(now);
    this.vitals.replaceChildren(...(play.duality ? vitalsOf(play, now.state) : []).map(({ icon, of, label, text }) => {
      const vital = this.el('span', 'sheet-vital');
      vital.dataset.of = of;
      vital.setAttribute('role', 'img');
      vital.setAttribute('aria-label', label);
      vital.append(lookIcon(this.options.body.ownerDocument, icon), text);
      return vital;
    }));
    this.showHead();
    // Not while a tick is on its way: the GM may still refuse it.
    if (going.marks.length === 0) going.landed = going.landed.map((roll) => withPast(play, this.stateOf(entry), roll));
    const offers = this.offersOf(entry, play);
    this.bar.show({
      side: going.side, reaction: play.duality ? going.reacts : null, added: bonusesText(play, [...going.armed], going.boost), critical: blaze ? null : going.critical, message: this.message, boons: now.state?.boons ?? [],
      offers, picked: going.picked, damage: damageText(play, going.landed),
    });
    // With the sheet closed, its button says that a roll brought something.
    this.offering(!this.open && offers.some(({ buttons, quiet }) => buttons.length > 0 && !quiet));
  }

  /** Scrolled past the hero's tracks, the drawer's head says whose sheet it is and what they have left. */
  private showHead(): void {
    const { title } = this;
    if (!title) return;
    const tracks = this.open ? this.options.body.querySelector('.sheet-card')?.shadowRoot?.querySelector('.connect-tracks') : null;
    const head = title.parentElement!;
    const past = tracks !== null && tracks !== undefined && this.vitals.childElementCount > 0 && tracks.getBoundingClientRect().bottom < head.getBoundingClientRect().bottom;
    if (past === !this.vitals.hidden) return;
    this.vitals.hidden = !past;
    head.classList.toggle('is-past', past);
    title.textContent = past ? this.current()?.name ?? this.titleText : this.titleText;
  }

  /** Marks the button of the closed sheet: the player's roll brought something to take there. */
  private offering(there: boolean): void {
    const { toggleButton } = this.options;
    toggleButton.classList.toggle('has-offer', there);
    if (there) toggleButton.setAttribute('aria-description', 'Your roll brings something');
    else toggleButton.removeAttribute('aria-description');
  }

  private close(): void {
    this.setOpen(false);
    this.options.toggleButton.focus({ preventScroll: true });
  }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
    const element = this.options.body.ownerDocument.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  private rollButton(tokenId: string, roll: SheetRollRef, label: string, title: string, advantage: boolean): HTMLButtonElement {
    const button = this.el('button', 'sheet-roll', label);
    button.type = 'button';
    this.wireRoll(button, tokenId, roll, title, advantage);
    return button;
  }

  /** Makes `button` (a sheet's roll button, or a dice link of Atlas's card) ask the GM to roll `roll`. */
  private wireRoll(button: HTMLElement, tokenId: string, roll: SheetRollRef, title: string, advantage: boolean): void {
    button.setAttribute('aria-label', `Roll ${title}`);
    const send = (side: AdvantageSide | null): void => this.roll(tokenId, roll, advantage ? side : null);
    button.addEventListener('click', (event) => send(advantageSide(event.shiftKey, event.altKey)));
    // Enter and Space roll with the side their modifiers ask for, which a button's own click would drop.
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      send(advantageSide(event.shiftKey, event.altKey));
    });
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      // A menu key or Shift+F10 is no right button: the menu hangs from the roll.
      const box = button.getBoundingClientRect();
      const at = event.button === 2 ? { x: event.clientX, y: event.clientY } : { x: box.left, y: box.bottom };
      this.openMenu(button, at, advantage ? MENU_CHOICES : MENU_CHOICES.slice(0, 1), send);
    });
  }

  /** Opens a roll's menu at a point of the page, inside the drawer. */
  private openMenu(from: HTMLElement, at: { x: number; y: number }, choices: typeof MENU_CHOICES, send: (side: AdvantageSide | null) => void): void {
    this.closeMenu(false);
    const { panel } = this.options;
    const doc = panel.ownerDocument;
    const element = doc.createElement('div');
    element.className = 'toolbar-menu sheet-roll-menu';
    element.setAttribute('role', 'menu');
    for (const choice of choices) {
      const entry = doc.createElement('button');
      entry.type = 'button';
      entry.className = 'menu-entry';
      entry.setAttribute('role', 'menuitem');
      const text = doc.createElement('span');
      text.textContent = choice.label;
      entry.append(iconElement(toolIconUrl(choice.icon)), text);
      entry.addEventListener('click', () => {
        this.closeMenu(true);
        send(choice.side);
      });
      element.append(entry);
    }
    panel.append(element);
    // In the drawer's own frame (an Obsidian pane is a containing block for fixed elements), kept inside it.
    const frame = panel.getBoundingClientRect();
    const left = Math.max(4, Math.min(at.x - frame.left, panel.clientWidth - element.offsetWidth - 4));
    const top = Math.max(4, Math.min(at.y - frame.top + panel.scrollTop, panel.scrollTop + panel.clientHeight - element.offsetHeight - 4));
    element.style.setProperty('--menu-x', `${left}px`);
    element.style.setProperty('--menu-y', `${top}px`);
    this.menu = { element, from };
    element.querySelector<HTMLButtonElement>('.menu-entry')?.focus({ preventScroll: true });
  }

  private closeMenu(refocus: boolean): void {
    const menu = this.menu;
    if (!menu) return;
    this.menu = null;
    menu.element.remove();
    if (refocus) menu.from.focus({ preventScroll: true });
  }

  private render(): void {
    this.closeMenu(false);
    this.controls = null;
    const { tabs, body, panel } = this.options;
    // The same sheet drawn anew stays where the player was reading.
    const scrollTop = this.drawn === this.picked ? panel.scrollTop : 0;
    this.drawn = this.picked;
    tabs.replaceChildren();
    tabs.hidden = this.entries.length < 2;
    for (const entry of this.entries) {
      const tab = this.el('button', 'sheet-tab', entry.name ?? entry.sheet?.name ?? 'Token');
      tab.type = 'button';
      tab.setAttribute('aria-pressed', String(entry.tokenId === this.picked));
      tab.addEventListener('click', () => {
        this.picked = entry.tokenId;
        this.render();
      });
      tabs.append(tab);
    }
    const entry = this.current();
    body.replaceChildren(...(entry ? sheetContent(
      entry,
      body.ownerDocument,
      (roll, label, title, advantage) => this.rollButton(entry.tokenId, roll, label, title, advantage),
      (link, roll, title, advantage) => this.wireRoll(link, entry.tokenId, roll, title, advantage),
      (root) => this.wireCard(root, entry),
    ) : []));
    panel.scrollTop = scrollTop;
    this.showValues();
  }

  private wireCard(root: HTMLElement, entry: TokenSheet): void {
    wireTabs(root, this.goingOf(entry.tokenId).tabs);
    const play = entry.card?.play;
    if (!play) return;
    // The sheet may have been sent anew since the card was drawn: each tap reads the one there is now.
    const now = (): TokenSheet => this.entries.find((candidate) => candidate.tokenId === entry.tokenId) ?? entry;
    this.controls = new CardPlayView(root, play, this.options.onPlay ? {
      mark: (track, value) => { this.mark(now(), { [track.key]: value }); },
      marks: (values, says) => {
        if (this.mark(now(), values) !== null && says) this.say(says);
      },
      use: (use, amount) => this.use(now(), play, use, amount),
      keep: ({ id }, value) => this.keep(now(), id, value),
      wear: (item, away, danger) => this.gear(entry.tokenId, item.id, { kind: 'gear', do: 'wear', item: item.id, ...(away.length > 0 ? { away } : {}), ...(danger ? { danger: true } : {}) }),
      stow: (item) => this.gear(entry.tokenId, item.id, { kind: 'gear', do: 'stow', item: item.id }),
      spend: (item, way, amount) => this.gear(entry.tokenId, item.id, { kind: 'gear', do: 'spend', item: item.id, ...(way > 0 ? { way } : {}), ...(amount > 1 ? { amount } : {}) }),
      again: (use) => {
        const seq = this.ask(entry.tokenId, { kind: 'again', use: use.id });
        if (seq !== null) this.change((going) => { going.waiting.set(use.id, seq); });
      },
      rest: {
        ask: (rest, moves) => { if (this.ask(entry.tokenId, { kind: 'rest', do: 'ask', rest, moves }) !== null) this.say(''); },
        cancel: () => {
          if (this.ask(entry.tokenId, { kind: 'rest', do: 'cancel' }) !== null) this.change((going) => { going.restBack = true; });
        },
      },
      arm: ({ name }) => this.change((going) => { if (!going.armed.delete(name)) going.armed.add(name); }),
      boost: () => this.change((going) => { going.boost = !going.boost; }),
    } : null);
  }
}

/** What a roll on the sheet is drawn as: a button that asks the GM to roll it, or plain text in a preview. */
export type RollMaker = (roll: SheetRollRef, label: string, title: string, advantage: boolean) => HTMLElement;
/** What a dice link of Atlas's card does: asks the GM to roll it; nothing in a preview. */
export type RollBinder = (link: HTMLElement, roll: SheetRollRef, title: string, advantage: boolean) => void;
/** Makes the rest of Atlas's card work once it is drawn: its tabs, boxes and buttons. A preview only shows its values. */
export type CardBinder = (root: HTMLElement) => void;

/**
 * A token's sheet as elements: its name, its resources as Atlas's stat block gauges (`TrackView`: a thin track filled in
 * the accent, with "current / max"), and its stat block, the rolls in it made by `roll`. The drawer and the Ctrl+hover
 * preview draw it alike.
 */
export function sheetContent(entry: TokenSheet, doc: Document, roll: RollMaker, bindRoll?: RollBinder, bindCard?: CardBinder): HTMLElement[] {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const line = (label: string, value: string): HTMLElement => {
    const row = el('p', 'sheet-line');
    row.append(el('span', 'sheet-label', `${label} `), doc.createTextNode(value));
    return row;
  };
  const parts: HTMLElement[] = [];
  const sheet = entry.sheet;
  // Atlas's card, as the GM sees it, where the GM's Atlas drew one: it carries its own name.
  const card = entry.card ? el('div', 'sheet-card') : null;
  if (card && entry.card) {
    if (entry.card.unread) parts.push(el('p', 'sheet-older', 'This page is older than your GM\u2019s Connect. Reload it to play from this sheet.'));
    const root = renderCard(card, entry.card, (link, index, cardRoll) => {
      if (!bindRoll) return;
      link.classList.add('is-connect-roll');
      bindRoll(link, { kind: 'card', index, text: cardRoll.text }, `${cardRoll.label}: ${cardRoll.formula}`, mayHaveAdvantage(cardRoll.formula));
    });
    layTables(root);
    dressCard(root, entry.card.play);
    if (bindCard) bindCard(root);
    else if (entry.card.play) new CardPlayView(root, entry.card.play, null).show({ state: entry.state, armed: new Set(), boost: false, critical: false, waiting: new Set(), changing: null });
    parts.push(card);
  } else parts.push(el('h3', 'sheet-name', entry.name ?? sheet?.name ?? 'Token'));
  if (sheet?.subtitle && !card) parts.push(el('p', 'sheet-subtitle', sheet.subtitle));
  // A card leaves out the numbers: the token's bars already show them, and Atlas's card has its own.
  if (entry.resources.length > 0 && !card) {
    const numbers = el('div', 'sheet-numbers');
    for (const resource of entry.resources) {
      const row = el('div', 'sheet-number');
      const label = el('span', 'sheet-number-name', resource.name);
      const gauge = el('span', 'sheet-gauge');
      const track = el('span', 'sheet-gauge-track');
      track.setAttribute('role', 'meter');
      track.setAttribute('aria-label', resource.name);
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', String(resource.max));
      track.setAttribute('aria-valuenow', String(resource.current));
      const fill = el('span', 'sheet-gauge-fill');
      const share = resource.max > 0 ? Math.max(0, Math.min(1, resource.current / resource.max)) : 0;
      fill.style.setProperty('--sheet-gauge-share', String(share));
      track.append(fill);
      gauge.append(track, el('span', 'sheet-number-value', `${formatNumber(resource.current)} / ${formatNumber(resource.max)}`));
      row.append(label, gauge);
      numbers.append(row);
    }
    parts.push(numbers);
  }
  if (card) return parts;
  if (!sheet) {
    parts.push(el('p', 'sheet-empty', 'No stat block is linked to this token.'));
    return parts;
  }
  const basics = [['Armor class', sheet.ac], ['Hit points', sheet.hp], ['Speed', sheet.speed]] as const;
  for (const [label, value] of basics) if (value) parts.push(line(label, value));
  if (sheet.stats) {
    const stats = el('div', 'sheet-stats');
    sheet.stats.forEach((score, index) => {
      const name = ABILITY_NAMES[index] ?? '';
      const cell = el('div', 'sheet-stat');
      cell.append(el('span', 'sheet-stat-name', name), el('span', 'sheet-stat-score', String(score)));
      cell.append(roll({ kind: 'check', index }, signed(modifierOf(score)), `${name} check`, true));
      stats.append(cell);
    });
    parts.push(stats);
  }
  const bonusRow = (title: string, kind: 'save' | 'skill', list: PlayerSheet['saves']): void => {
    if (list.length === 0) return;
    const row = el('div', 'sheet-bonuses');
    row.append(el('span', 'sheet-label', title));
    list.forEach((bonus, index) => row.append(roll({ kind, index }, `${bonus.label} ${signed(bonus.bonus)}`, `${bonus.label}${kind === 'save' ? ' save' : ''}`, true)));
    parts.push(row);
  };
  bonusRow('Saves', 'save', sheet.saves);
  bonusRow('Skills', 'skill', sheet.skills);
  for (const entryLine of sheet.lines) parts.push(line(entryLine.label, entryLine.text));
  sheet.sections.forEach((section, sectionIndex) => {
    // A template's values before its first heading stand under none.
    if (section.title) parts.push(el('h4', 'sheet-section', section.title));
    section.items.forEach((item, itemIndex) => {
      const paragraph = el('p', 'sheet-item');
      if (item.name) paragraph.append(el('strong', '', `${item.name}. `));
      for (const part of textParts(item.desc, item.rollable)) {
        if ('roll' in part) {
          const ref: SheetRollRef = { kind: 'text', section: sectionIndex, item: itemIndex, index: part.roll, text: part.text };
          paragraph.append(roll(ref, part.text, `${rollableName(item, part.roll) || section.title}: ${part.formula}`, mayHaveAdvantage(part.formula)));
        } else paragraph.append(doc.createTextNode(part.text));
      }
      parts.push(paragraph);
    });
  });
  return parts;
}
