/**
 * Settles what players do on their own sheets besides a plain roll (`sheet-play`, and a roll that adds an Experience):
 * always on the GM's own copy of the card and the values the GM's Atlas has for the token now, by the rules the page
 * shows them (`cardPlay.ts`), so a player pays what it costs and only where they can. Nothing is paid for a roll that
 * was not made. How often a limit ("once per rest") was used is remembered for the session only, by the hero's note, so
 * it holds on every map; a rest the sheet shows as taken gives those back, and so does the player's own tap.
 */
import {
  diceOf, gained, keptOf, settleBonuses, settleUse, useText, withBonuses,
  type CardPlay, type CardState, type CardUse, type PlayRefusal, type RollWith, type SheetPlay,
} from '../../../../packages/atlas-host/src/sheets/cardPlay';
import type { UsePeriod } from '../../../../packages/atlas-host/src/sheets/abilityText';
import type { StockValues } from '../../../connect/stockValues';
import type { SessionPlayer } from '../GmSession';
import type { PlayerRollExtras, SheetRollExtras } from './DiceHost';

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
  /** Tells the GM something a player used that no roll shows. */
  notify?(message: string): void;
  now?(): number;
}

/** A rest taken back this soon was a slip of the finger, and what it gave back is taken back with it. */
const SLIP_MS = 15_000;

type Rec = Record<string, unknown>;
const isObject = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

const signed = (value: number): string => (value < 0 ? String(value) : `+${value}`);

export class SheetPlays {
  /** How often each limit was used, by hero and the limit's id. */
  private readonly used = new Map<string, Map<string, number>>();
  /** Short rests left as last seen, by hero, and on which token: the hero's token on another map says nothing of a rest. */
  private readonly rests = new Map<string, { on: string; left: number }>();
  /** The last rests, by hero: the short rests left before each, and what was used up then. */
  private readonly beforeRest = new Map<string, Array<{ left: number; used: Map<string, number>; at: number }>>();

  constructor(private readonly options: SheetPlaysOptions) {}

  forget(): void {
    this.used.clear();
    this.rests.clear();
    this.beforeRest.clear();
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
    return { marks, ...(used.length > 0 ? { used: Object.fromEntries(used) } : {}) };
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
    const total = this.options.rollFor?.(player, withBonuses(formula, settled.bonuses), extras) ?? null;
    if (total === null) return { reason: 'busy' };
    return this.keep(token, settled.marks);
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

  private use(player: SessionPlayer, token: PlayedToken, asked: Extract<SheetPlay, { kind: 'use' }>): PlayRefusal | null {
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

    const extras: SheetRollExtras = { abilityName: use.damage && !use.damage.other && !use.roll ? `${use.name} damage` : use.name };
    const dice = diceOf(play, use, state, { amount, critical: asked.critical === true });
    let rolled = false;
    if (use.roll) {
      const how: PlayerRollExtras = { ...(asked.side ? { advantage: asked.side } : {}), ...(use.roll.reaction || asked.reaction ? { reaction: true } : {}) };
      if (this.rolls(player, withBonuses(signed(use.roll.bonus), added.bonuses), { ...extras, ...how }) === null) return { reason: 'busy' };
      rolled = true;
    } else {
      for (const gain of use.gain) {
        if (!gain.dice) continue;
        const total = this.rolls(player, gain.dice, extras);
        if (total === null) return { reason: 'busy' };
        const track = play.tracks.find((candidate) => candidate.of === gain.of && !candidate.fixed);
        if (track) marks[track.key] = gained(track, { marks: { ...state.marks, ...marks } }, total);
        rolled = true;
      }
      if (dice && !rolled) {
        if (this.rolls(player, dice, extras) === null) return { reason: 'busy' };
        rolled = true;
      }
    }
    const refused = this.keep(token, marks);
    if (refused) return refused;
    if (use.limit) this.count(token.hero, use.limit.id);
    if (!rolled) this.tell(player, play, use, amount);
    return null;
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
