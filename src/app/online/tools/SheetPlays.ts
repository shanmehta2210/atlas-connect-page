/**
 * Settles what players do on their own sheets besides a plain roll (`sheet-play`, and a roll that adds an Experience):
 * always on the GM's own copy of the card and the values the GM's Atlas has for the token now, by the rules the page
 * shows them (`cardPlay.ts`), so a player pays what it costs and only where they can. Nothing is paid for a roll that
 * was not made. How often a limit ("once per rest") was used is remembered for the session only, by the hero's note, so
 * it holds on every map; a rest the sheet shows as taken gives those back, and so does the player's own tap. The numbers
 * a hero keeps beside their abilities outlast it (`heroNumbers.ts`).
 */
import {
  dealsDamage, diceFormulaOf, fitsKeep, gained, keptNumber, keptOf, rolledDice, settleBonuses, settleUse, useText, withBonuses,
  type CardBonus, type CardPlay, type CardState, type CardUse, type PaidDamage, type PlayRefusal, type RollFrom, type RollWith, type SheetPlay,
} from '../../../../packages/atlas-host/src/sheets/cardPlay';
import type { UsePeriod } from '../../../../packages/atlas-host/src/sheets/abilityText';
import { heroNumbers, type HeroNumbers } from '../../../connect/heroNumbers';
import type { StockValues } from '../../../connect/stockValues';
import type { SessionPlayer } from '../GmSession';
import type { PlayerRollExtras, PlayerRolls } from './DiceHost';

/** A token a player acts for: what its card offers, and where its values are kept. */
export interface PlayedToken {
  tokenId: string;
  /** What its limits are remembered by: the note it is of. */
  hero: string;
  play: CardPlay;
  /** The token's kept values (`resources`), as the GM's map has them. */
  values: unknown;
  viewId: string;
  mapPath: string;
}

export interface SheetPlaysOptions {
  /** Writes the token's values in the GM's Atlas; null where this Atlas cannot, and then nothing on a sheet can be marked. */
  values: StockValues | null;
  /** Rolls a formula as the player's roll and gives its total; null when it was refused. */
  rollFor?(player: SessionPlayer, formula: string, extras?: PlayerRollExtras): number | null;
  /** Rolls no formula says, and a player's last roll changed; without it an ability that asks for one is refused. */
  rolls?: PlayerRolls | null;
  /** Where the numbers heroes keep are; without it they hold for the session. */
  kept?: HeroNumbers | null;
  /** Tells the GM something a player used that no roll shows. */
  notify?(message: string): void;
  now?(): number;
}

/** A rest taken back this soon was a slip of the finger, and what it gave back is taken back with it. */
const SLIP_MS = 15_000;

type Rec = Record<string, unknown>;
const isObject = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

const signed = (value: number): string => (value < 0 ? String(value) : `+${value}`);

/** Damage paid for ahead. It holds while the player's last check is one of `checks`, of which it may see `most`. */
interface Paid {
  by: SessionPlayer;
  damage: PaidDamage;
  checks: Array<string | null>;
  most: number;
}

/** What is asked of a use: how, and by what state of the sheet. */
interface Using {
  asked: Extract<SheetPlay, { kind: 'use' }>;
  state: CardState;
  amount: number;
  bonuses: readonly CardBonus[];
  /** What the use makes of the tracks; a gain that is rolled is added. */
  marks: Record<string, number>;
}

export class SheetPlays {
  /** How often each limit was used, by hero and the limit's id. */
  private readonly used = new Map<string, Map<string, number>>();
  /** Short rests left as last seen, by hero, and on which token: the hero's token on another map says nothing of a rest. */
  private readonly rests = new Map<string, { on: string; left: number }>();
  /** The last rests, by hero: the short rests left before each, and what was used up then. */
  private readonly beforeRest = new Map<string, Array<{ left: number; used: Map<string, number>; at: number }>>();
  /** Damage paid for ahead, by hero. */
  private readonly paid = new Map<string, Paid[]>();
  private readonly numbers: HeroNumbers;

  constructor(private readonly options: SheetPlaysOptions) {
    this.numbers = options.kept ?? heroNumbers();
  }

  forget(): void {
    this.used.clear();
    this.rests.clear();
    this.beforeRest.clear();
    this.paid.clear();
  }

  /** What the token keeps of its card's tracks now, and how often its limits were used. */
  stateOf(token: PlayedToken): CardState {
    const { hero, play, values } = token;
    const marks: Record<string, number> = {};
    for (const track of play.tracks) {
      const value = isObject(values) && isObject(values[track.key]) ? (values[track.key] as Rec).current : undefined;
      if (typeof value === 'number' && Number.isFinite(value)) marks[track.key] = Math.max(0, Math.min(track.max, Math.round(value)));
    }
    this.watchRests(token, { marks });
    const used = [...(this.used.get(hero) ?? [])].filter(([id, times]) => times > 0 && play.uses.some((use) => use.limit?.id === id));
    const numbers = play.keeps?.length ? this.numbers.of(hero) : {};
    const kept = (play.keeps ?? []).flatMap((keep) => (Object.hasOwn(numbers, keep.id) && fitsKeep(keep, numbers[keep.id]!) ? [[keep.id, numbers[keep.id]!] as const] : []));
    const next = this.nextOf(hero);
    return { marks, ...(used.length > 0 ? { used: Object.fromEntries(used) } : {}), ...(kept.length > 0 ? { kept: Object.fromEntries(kept) } : {}), ...(next ? { next } : {}) };
  }

  /** What the hero's next damage gets. A Fear Die's result is that of one roll, and dice paid for before an attack are for that attack. */
  private nextOf(hero: string): PaidDamage | null {
    const held = (this.paid.get(hero) ?? []).filter((paid) => {
      const check = this.options.rolls?.lastCheck(paid.by)?.root ?? null;
      if (paid.checks.includes(check)) return true;
      return paid.checks.push(check) <= paid.most;
    });
    this.paid.set(hero, held);
    return held.length > 0 ? Object.assign({}, ...held.map(({ damage }) => damage)) as PaidDamage : null;
  }

  /**
   * A sheet that counts the short rests left shows a rest: one less is a short one, all of them again a long one. The
   * way back right after it was no rest but a slip put right, and what was used up is so again.
   */
  private watchRests({ hero, play, mapPath, tokenId }: PlayedToken, state: CardState): void {
    const track = play.tracks.find((candidate) => candidate.counts === 'down' && /\bshort rests?\b.*\b(?:remaining|left)\b/i.test(candidate.label));
    if (!track) return;
    const left = keptOf(track, state);
    const on = `${tokenId}|${mapPath}`;
    const seen = this.rests.get(hero);
    this.rests.set(hero, { on, left });
    if (seen?.on !== on) this.beforeRest.delete(hero);
    if (seen?.on !== on || seen.left === left) return;
    const before = seen.left;
    const now = this.options.now?.() ?? Date.now();
    const recent = (this.beforeRest.get(hero) ?? []).filter(({ at }) => now - at < SLIP_MS);
    this.beforeRest.set(hero, recent);
    const last = recent[recent.length - 1];
    if (last?.left === left) {
      recent.pop();
      this.used.set(hero, last.used);
      return;
    }
    const used = this.used.get(hero);
    recent.push({ left: before, used: new Map(used), at: now });
    const over: ReadonlySet<UsePeriod> = new Set<UsePeriod>(left < before ? ['rest'] : left === track.max ? ['rest', 'long-rest'] : []);
    for (const { limit } of play.uses) if (limit && over.has(limit.per)) used?.delete(limit.id);
  }

  /** Does what the player asks; null when done, else why not. */
  apply(player: SessionPlayer, token: PlayedToken, asked: SheetPlay): PlayRefusal | null {
    switch (asked.kind) {
      case 'mark': return this.mark(token, asked.values);
      case 'use': return this.use(player, token, asked);
      case 'keep': return this.keepNumber(player, token, asked.keep, asked.value);
      case 'again': {
        const id = token.play.uses.find((use) => use.id === asked.use)?.limit?.id;
        const used = this.used.get(token.hero);
        if (id === undefined || !used?.get(id)) return { reason: 'no' };
        used.set(id, used.get(id)! - 1);
        return null;
      }
    }
  }

  /** Rolls `formula` for the player with what the sheet adds to it, paid for once it was rolled. */
  roll(player: SessionPlayer, token: PlayedToken, formula: string, extras: PlayerRollExtras, added: RollWith): PlayRefusal | null {
    const settled = settleBonuses(token.play, added.bonuses, added.boost === true, this.stateOf(token));
    if ('refused' in settled) return settled.refused;
    if (!this.canKeep(token, settled.marks)) return { reason: 'not-held' };
    const from: RollFrom = { tokenId: token.tokenId, ...extras.from, ...(settled.bonuses.some((bonus) => bonus.experience) ? { experience: true } : {}) };
    if (this.rolls(player, withBonuses(formula, settled.bonuses), { ...extras, from }) === null) return { reason: 'busy' };
    return this.keep(token, settled.marks);
  }

  private keepNumber(player: SessionPlayer, token: PlayedToken, id: string, value: number): PlayRefusal | null {
    const keep = token.play.keeps?.find((candidate) => candidate.id === id);
    if (!keep || !fitsKeep(keep, value)) return { reason: 'no' };
    const before = keptNumber(token.play, this.stateOf(token), id);
    this.numbers.set(token.hero, id, value);
    // What a hero changes at a rest or a new level the GM hears of; a token more or less on a card they do not.
    if (before !== value && (keep.as === 'number' || keep.as === 'die')) this.options.notify?.(`${player.name}: ${keep.name}, ${keep.label} ${keep.as === 'die' ? 'd' : ''}${value}`);
    return null;
  }

  private mark(token: PlayedToken, values: Readonly<Record<string, number>>): PlayRefusal | null {
    const marks: Record<string, number> = {};
    for (const [key, value] of Object.entries(values)) {
      const track = token.play.tracks.find((candidate) => candidate.key === key);
      if (!track || track.fixed) return { reason: 'no' };
      marks[key] = Math.min(track.max, value);
    }
    return this.keep(token, marks);
  }

  private use(player: SessionPlayer, token: PlayedToken, asked: Using['asked']): PlayRefusal | null {
    const { play } = token;
    const use = play.uses.find((candidate) => candidate.id === asked.use);
    // One that pays for an Experience goes with the roll that adds it.
    if (!use || use.experience !== undefined) return { reason: 'no' };
    const state = this.stateOf(token);
    const amount = asked.amount ?? 1;
    // What it costs, and whether the GM's map can take it, is known before anything is rolled.
    const paid = settleUse(play, use, state, amount);
    if ('refused' in paid) return paid.refused;
    const after: CardState = { ...state, marks: { ...state.marks, ...paid.marks } };
    const added = use.roll && asked.with ? settleBonuses(play, asked.with.bonuses, asked.with.boost === true, after) : { marks: {}, bonuses: [] };
    if ('refused' in added) return added.refused;
    const marks = { ...paid.marks, ...added.marks };
    if (!this.canKeep(token, marks)) return { reason: 'not-held' };
    const made = this.make(player, token, use, { asked, state, amount, bonuses: added.bonuses, marks });
    if (typeof made === 'object') return made;
    const refused = this.keep(token, marks);
    if (refused) return refused;
    if (use.limit) this.count(token.hero, use.limit.id);
    if (made === 'untold') this.tell(player, play, use, amount);
    return null;
  }

  /** Does what a use does besides its price: `rolled` where a roll shows it, `untold` where nothing does, else why it could not. */
  private make(player: SessionPlayer, token: PlayedToken, use: CardUse, using: Using): 'rolled' | 'untold' | PlayRefusal {
    const { asked, bonuses } = using;
    const reaction = use.roll?.reaction === true || asked.reaction === true;
    const from: RollFrom = {
      tokenId: token.tokenId, use: use.id, ...(bonuses.some((bonus) => bonus.experience) ? { experience: true } : {}),
      ...(use.roll && reaction ? { reaction: true } : {}), ...(asked.critical ? { critical: true } : {}),
    };
    if (use.roll) {
      const extras: PlayerRollExtras = { abilityName: use.name, from, ...(asked.side ? { advantage: asked.side } : {}), ...(reaction ? { reaction: true } : {}) };
      return this.rolls(player, withBonuses(signed(use.roll.bonus), bonuses), extras) === null ? { reason: 'busy' } : 'rolled';
    }
    if (use.gain.some((gain) => gain.dice)) return this.rollGains(player, token, use, using, { abilityName: use.name, plain: true, from });
    const { rolls } = this.options;
    if (use.damage) return this.rollDamage(player, token, use, using, { abilityName: use.damage.other ? use.name : `${use.name} damage`, plain: true, from });
    if (use.again) {
      const done = rolls?.rollAgain(player, { ...use.again, ...(asked.roll ? { roll: asked.roll } : {}), ...(asked.dice ? { dice: asked.dice } : {}) }, { abilityName: use.name, from }) ?? 'none';
      return done === 'done' ? 'rolled' : { reason: done === 'busy' ? 'busy' : 'no-roll' };
    }
    if (use.calms && !rolls?.calm(player)) return { reason: 'no-roll' };
    if (use.next) {
      const check = rolls?.lastCheck(player) ?? null;
      if (use.next.fear && !check) return { reason: 'no-roll' };
      const damage: PaidDamage = { ...(use.next.fear ? { fear: check!.fear } : {}), ...(use.next.die ? { die: use.next.die, ...(use.weapon ? { weapon: use.weapon } : {}) } : {}) };
      this.paid.set(token.hero, [...(this.paid.get(token.hero) ?? []), { by: player, damage, checks: [check?.root ?? null], most: use.next.fear ? 1 : 2 }]);
    }
    return 'untold';
  }

  private rollGains(player: SessionPlayer, token: PlayedToken, use: CardUse, { state, marks }: Using, extras: PlayerRollExtras): 'rolled' | PlayRefusal {
    for (const gain of use.gain) {
      if (!gain.dice) continue;
      const total = this.rolls(player, gain.dice, extras);
      if (total === null) return { reason: 'busy' };
      const track = token.play.tracks.find((candidate) => candidate.of === gain.of && !candidate.fixed);
      if (track) marks[track.key] = gained(track, { marks: { ...state.marks, ...marks } }, total);
    }
    return 'rolled';
  }

  private rollDamage(player: SessionPlayer, token: PlayedToken, use: CardUse, { asked, state, amount }: Using, extras: PlayerRollExtras): 'rolled' | 'untold' | PlayRefusal {
    const { rolls } = this.options;
    const dice = rolledDice(token.play, use, state, { amount, critical: asked.critical === true });
    if (!dice) return 'untold';
    if (use.chain) return (rolls?.rollChain(player, dice.sides, extras) ?? null) === null ? { reason: 'busy' } : 'rolled';
    const rolled = rolls ? rolls.rollDice(player, dice, extras) : this.rolls(player, diceFormulaOf(dice), extras) === null ? null : { shown: [] };
    if (!rolled) return { reason: 'busy' };
    if (dealsDamage(use) && state.next) this.paid.set(token.hero, (this.paid.get(token.hero) ?? []).filter(({ damage }) => damage.die !== undefined && damage.weapon !== use.weapon));
    const { tells } = dice.rules;
    if (tells && rolled.shown.some(({ value, max }) => value === (tells.shows === 'most' ? max : tells.shows))) this.options.notify?.(`${player.name}: ${use.name}. ${tells.text}`);
    return 'rolled';
  }

  private rolls(player: SessionPlayer, formula: string, extras: PlayerRollExtras): number | null {
    return this.options.rollFor?.(player, formula, extras) ?? null;
  }

  private count(hero: string, limitId: string): void {
    const used = this.used.get(hero) ?? new Map<string, number>();
    used.set(limitId, (used.get(limitId) ?? 0) + 1);
    this.used.set(hero, used);
  }

  /** The GM hears of what no roll shows: "Anna: Second Wind (Spend a Hope)". */
  private tell(player: SessionPlayer, play: CardPlay, use: CardUse, amount: number): void {
    const does = use.cost.length + use.gain.length > 0 || use.advantage ? ` (${useText(play, use, undefined, amount)})` : '';
    this.options.notify?.(`${player.name}: ${use.name}${does}`);
  }

  /** Whether these values can be written now; nothing to write always can. */
  private canKeep(token: PlayedToken, marks: Readonly<Record<string, number>>): boolean {
    return Object.keys(marks).length === 0 || (this.options.values?.holds(token.viewId, token.mapPath, token.tokenId) ?? false);
  }

  private keep(token: PlayedToken, marks: Readonly<Record<string, number>>): PlayRefusal | null {
    if (Object.keys(marks).length === 0) return null;
    const values = Object.fromEntries(Object.entries(marks).map(([key, current]) => [key, { current, max: token.play.tracks.find((track) => track.key === key)?.max ?? current }]));
    return this.options.values?.write(token.viewId, token.mapPath, token.tokenId, values) ? null : { reason: 'not-held' };
  }
}
