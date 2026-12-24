/**
 * The rests heroes take from their sheets. A player picks two moves and asks; the GM gets one question for everyone who
 * asked, and nothing happens before they allow it. Then the card's count of short rests moves, which gives back what is
 * used "once per rest", and each move waits on the player's sheet for their tap: its dice are rolled as their roll and
 * clear what they clear. A move done for an ally is only rolled: whose marks go is up to the table. What a rest gives
 * the GM's Fear is theirs to add. Held for the session.
 */
import { gained, keptOf, type CardState, type PlayRefusal } from '../../../../packages/atlas-host/src/sheets/cardPlay';
import { moveDice, moveMarks, restsTrack } from '../../../../packages/atlas-host/src/sheets/cardRest';
import { moveName, movesText, type CardRest, type RestKind, type RestPlay } from '../../../../packages/atlas-host/src/sheets/restMoves';
import type { SessionPlayer } from '../GmSession';
import type { PlayerRollExtras } from './DiceHost';
import type { PlayedToken } from './SheetPlays';

/** A rest a player asked for, as the GM reads it. */
export interface RestAsked {
  player: string;
  rest: RestKind;
  moves: string;
  /** The card counts short rests, and none is left. */
  noneLeft?: true;
}

/** Puts the question to the GM; the answer is for everyone in it. */
export type AskRests = (asked: readonly RestAsked[], answers: { allow: () => void; deny: () => void }) => { hide(): void };

export interface SheetRestsOptions {
  ask: AskRests | null;
  /** The token as it is now; null where its player cannot act for it any more, or the GM's map is another. */
  tokenNow(playerId: string, tokenId: string): PlayedToken | null;
  stateOf(token: PlayedToken): CardState;
  /** Writes values of the token's tracks; false where the GM's Atlas does not hold it. */
  keep(token: PlayedToken, marks: Record<string, number>): boolean;
  canKeep(token: PlayedToken, marks: Record<string, number>): boolean;
  roll(player: SessionPlayer, formula: string, extras: PlayerRollExtras): number | null;
  /** The hero rested where no count on the card says so. */
  over(token: PlayedToken, rest: RestKind): void;
  say(player: SessionPlayer, text: string): void;
  /** Something of the player's hero changed: their sheet is sent. */
  changed(playerId: string): void;
}

interface Taken extends CardRest {
  player: SessionPlayer;
  tokenId: string;
}

export const OTHER_MAP = 'open the map they are on, then allow the rest.';

export class SheetRests {
  private readonly taken = new Map<string, Taken>();
  private question: { hide(): void } | null = null;

  constructor(private readonly options: SheetRestsOptions) {}

  forget(): void {
    this.taken.clear();
    this.question?.hide();
    this.question = null;
  }

  /** The rest a hero asked for or is taking, as their sheet has it. */
  restOf(hero: string): CardRest | undefined {
    const taken = this.taken.get(hero);
    if (!taken) return undefined;
    const { rest, moves, granted, done } = taken;
    return { rest, moves: [...moves], ...(granted ? { granted } : {}), ...(done?.length ? { done: [...done] } : {}) };
  }

  /** Players who left the table for good ask for nothing any more. */
  retain(known: ReadonlySet<string>): void {
    let gone = false;
    for (const [hero, { player, granted }] of this.taken) {
      if (known.has(player.playerId)) continue;
      this.taken.delete(hero);
      gone ||= !granted;
    }
    if (gone) this.ask();
  }

  apply(player: SessionPlayer, token: PlayedToken, asked: RestPlay): PlayRefusal | null {
    if (!token.play.rests || !this.options.ask) return { reason: 'no' };
    const { hero } = token;
    const taken = this.taken.get(hero);
    if (asked.do === 'ask') {
      this.taken.set(hero, { player, tokenId: token.tokenId, rest: asked.rest, moves: [...asked.moves] });
      this.ask();
      return null;
    }
    if (!taken) return { reason: 'no' };
    if (asked.do === 'cancel') {
      this.taken.delete(hero);
      if (!taken.granted) this.ask();
      return null;
    }
    if (!taken.granted || taken.done?.includes(asked.at)) return { reason: 'no' };
    const refusal = asked.do === 'move' ? this.move(player, token, taken, asked) : null;
    if (refusal) return refusal;
    taken.done = [...taken.done ?? [], asked.at];
    if (taken.done.length >= taken.moves.length) this.taken.delete(hero);
    return null;
  }

  private move(player: SessionPlayer, token: PlayedToken, { rest, moves }: CardRest, asked: Extract<RestPlay, { do: 'move' }>): PlayRefusal | null {
    const { options } = this;
    const { play, tokenId } = token;
    const move = moves[asked.at];
    if (!move) return { reason: 'no' };
    const ally = asked.ally === true && (move === 'wounds' || move === 'armor');
    const name = `${moveName(move, rest)}${ally ? ' for an ally' : ''}`;
    const state = options.stateOf(token);
    // Whether the GM's map can take it is known before anything is rolled.
    if (!ally && !options.canKeep(token, moveMarks(play, state, move, rest, { rolled: 1 }))) return { reason: 'not-held' };
    const dice = moveDice(play, move, rest);
    const rolled = dice ? options.roll(player, dice, { abilityName: name, plain: true, from: { tokenId } }) : 0;
    if (rolled === null) return { reason: 'busy' };
    if (ally) {
      options.say(player, `${player.name}: ${name}${dice ? ` (${rolled})` : ''}`);
      return null;
    }
    const kept = options.keep(token, moveMarks(play, state, move, rest, { rolled, together: asked.together === true }));
    // A roll is seen by everyone; what none shows the GM hears of.
    if (!dice) options.say(player, `${player.name}: ${name}${move === 'prepare' && asked.together ? ' together' : ''}`);
    return kept ? null : { reason: 'not-held' };
  }

  // ── The GM's answer ────────────────────────────────────────────────────

  private waiting(): Array<[string, Taken]> {
    return [...this.taken].filter(([, { granted }]) => !granted);
  }

  /** Puts the question anew: everyone who waits for an answer is in it. */
  private ask(): void {
    this.question?.hide();
    this.question = null;
    const waiting = this.waiting();
    if (waiting.length === 0) return;
    this.question = this.options.ask?.(waiting.map(([, { player, tokenId, rest, moves }]) => {
      const token = this.options.tokenNow(player.playerId, tokenId);
      const track = token ? restsTrack(token.play) : undefined;
      const none = rest === 'short' && track !== undefined && keptOf(track, this.options.stateOf(token!)) === 0;
      return { player: player.name, rest, moves: movesText(moves, rest), ...(none ? { noneLeft: true as const } : {}) };
    }), { allow: () => this.allow(), deny: () => this.deny() }) ?? null;
  }

  private allow(): void {
    this.question = null;
    let held = true;
    for (const [, taken] of this.waiting()) {
      if (this.grant(taken)) this.options.changed(taken.player.playerId);
      else {
        held = false;
        this.options.say(taken.player, `${taken.player.name}: ${OTHER_MAP}`);
      }
    }
    if (!held) this.ask();
  }

  private grant(taken: Taken): boolean {
    const { options } = this;
    const token = options.tokenNow(taken.player.playerId, taken.tokenId);
    if (!token) return false;
    const track = restsTrack(token.play);
    const state = options.stateOf(token);
    const left = track ? keptOf(track, state) : 0;
    const next = track ? taken.rest === 'long' ? gained(track, state, track.max) : Math.max(0, left - 1) : left;
    if (track && next !== left) {
      if (!options.keep(token, { [track.key]: next })) return false;
    } else options.over(token, taken.rest);
    taken.granted = true;
    return true;
  }

  private deny(): void {
    this.question = null;
    for (const [hero, { player }] of this.waiting()) {
      this.taken.delete(hero);
      this.options.changed(player.playerId);
    }
  }
}
