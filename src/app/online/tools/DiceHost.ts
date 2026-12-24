/**
 * Dice in an online session. A player's roll (`dice-roll`) is rolled through Atlas (`dice.roll`) with the dice rules
 * of the collection holding their own scene's map (exploding dice, the critical rule), so it cannot be faked, and joins
 * Atlas's dice log, toasts and sounds under the player's name. The log stays one, shared: every roll the dice log gets,
 * the GM's and players', goes to every admitted player as `dice-log`, marked `mine` for the player who rolled it; each
 * admission replays the latest 50, newest first. Every entry is worked out per recipient (P5): a roll named after a
 * token keeps that name only for the players of the scene the GM's view showed it on; everyone else reads "GM". While
 * more than one scene is in use a player's roll carries the roller's scene name (D7, P9). A player's physical roll
 * (`dice-result`, thrown on Tabletop's board) is judged by the same rules (`physicalRolls.ts`) and published into that
 * log; a roll of their sheet is named from the GM's own copy of it, never by the player. More than 2 rolls a second
 * from one player, of either kind, are ignored. A `GmSession` handler, started after the token control host.
 *
 * For their sheets (`SheetPlays`) it also makes rolls no formula says, and rolls dice of a player's last roll again
 * (`handRolls.ts`), published into the same log.
 */
import { inLook, type DiceLook } from '../diceLook';
import type { DiceRollRequest, DiceRollResult, Disposer } from '@atlas-vtt/api-types';
import type { StockFear } from '../../../connect/stockFear';
import type { SessionHandler, SessionPlayer } from '../GmSession';
import { dualityOutcome, type DualityOutcome } from '../page/dualityRoll';
import { MAX_CONTROL_MESSAGE_BYTES, type ControlMessage } from '../protocol';
import { RateLimit } from '../rateLimit';
import type { SceneSession } from '../scene/sceneSources';
import { admitted } from '../scene/slotAudience';
import type { SlotProjection } from '../scene/slotViews';
import { publishedRoll, rollAgain, rollChain, rollDamage, type AgainAsked, type HandDie, type HandRoll, type RollDie } from './handRolls';
import { cleanSceneLabel, DICE_LIMITS, diceLogEntry, entryFor, GM_ROLLER_NAME, playerRollFormula, type DiceLogEntry, type OfferedDiceRules, type PhysicalRoll } from './toolMessages';
import { critOf, DEFAULT_DICE_RULES, physicalRollResult, rerollExpectation, type RerollExpectation } from './physicalRolls';
import { diceFormulaOf, type RolledDice, type RollFrom } from '../../../../packages/atlas-host/src/sheets/cardPlay';
import type { AdvantageSide, SheetRollRef } from '../../../../packages/atlas-host/src/sheets/sheets';

/** What a roll from a player's sheet adds: the ability Atlas's toast names it after, and the side it is rolled with. */
export interface SheetRollExtras {
  abilityName?: string;
  advantage?: AdvantageSide;
  /** No check: never the players' own dice (Hope and Fear), even where it rolls as many of the same size (two d12). */
  plain?: true;
}

/** A player's roll as `DiceHostOptions.roll` gets it: Atlas's request and what a roll from a sheet adds. */
export type PlayerRollRequest = DiceRollRequest & SheetRollExtras & {
  /** The colours the player gave their dice. */
  look?: DiceLook;
};

/** What a player's roll is besides, which Atlas's dice are not told: a reaction roll brings nobody Hope or Fear; what of their sheet it was for. */
export interface PlayerRollExtras extends SheetRollExtras {
  reaction?: true;
  from?: RollFrom;
}

/** A player's last roll of the Duality Dice, as the abilities on their sheet look back at it. */
export interface LastCheck {
  id: string;
  /** The entry it began as: dice rolled again make it another one, but no other roll. */
  root: string;
  hope: number;
  fear: number;
}

/** What a player's sheet asks of the dice besides rolling a formula. */
export interface PlayerRolls {
  /** Rolls damage dice, by their rules where they have any; null when it was too fast. `shown`: the dice that count. */
  rollDice(player: SessionPlayer, dice: RolledDice, extras: PlayerRollExtras): { shown: Array<{ value: number; max: number }> } | null;
  /** Rolls a die on until it shows less than before. */
  rollChain(player: SessionPlayer, sides: number, extras: PlayerRollExtras): number | null;
  /** Rolls dice of the player's last roll again; `none`: it was not their last, or has no such dice. */
  rollAgain(player: SessionPlayer, asked: AgainAsked & { roll?: string }, extras: PlayerRollExtras): 'done' | 'busy' | 'none';
  lastCheck(player: SessionPlayer): LastCheck | null;
  /** Takes back the Fear the player's last roll gave the GM; false where it did not come with Fear. */
  calm(player: SessionPlayer): boolean;
}

/**
 * Dice APIs that roll `SheetRollExtras` themselves (Connect's stand-in for a stock Atlas, whose dice tool takes the
 * ability and the side). Any other is asked with Atlas's own request, the extras folded in (`foldedRequest`).
 */
export const SHEET_AWARE_DICE = new WeakSet<object>();

/** Longest roll label Atlas's API takes (`rolledBy`). */
const MAX_API_ROLLED_BY = 40;

/**
 * A sheet roll as an Atlas API without the extras takes it: the ability in the roller's name ("Anna: Dagger"), and the
 * side as a d20 kept high or low, the dice of a d20 system's stat block (a bare bonus is added to `2d20kh1`).
 */
export function foldedRequest(request: PlayerRollRequest): DiceRollRequest {
  const { abilityName, advantage, plain: _plain, look: _look, ...base } = request;
  const rolledBy = base.rolledBy && abilityName ? `${base.rolledBy}: ${abilityName}`.slice(0, MAX_API_ROLLED_BY) : base.rolledBy;
  let { formula } = base;
  if (advantage) {
    const keep = advantage === 'advantage' ? '2d20kh1' : '2d20kl1';
    if (/^[+-]\d+$/.test(formula)) formula = `${keep}${formula}`;
    else formula = formula.replace(/^1?d20(?![\d!k])/i, keep);
  }
  return { ...base, formula, ...(rolledBy !== undefined ? { rolledBy } : {}) };
}

/** Every roll Atlas's dice log gets (`dice.onRolled`), and a way to add one made elsewhere (`dice.publish`). */
export interface DiceFeed {
  subscribe(listener: (result: DiceRollResult) => void): Disposer;
  publish(result: DiceRollResult): void;
}

export interface DiceHostOptions {
  session: SceneSession;
  /** Each player's scene, the one the GM's view shows, and how many are in use: names and labels come from them. */
  projection: Pick<SlotProjection, 'slotOf' | 'shownSlot' | 'scenesInUse'>;
  /** Rolls and logs by the rules of the collection holding `mapPath` (`dice.roll`); the feed hears the roll before this returns. */
  roll(request: PlayerRollRequest): DiceRollResult;
  feed: DiceFeed;
  /** The dice rules of the collection holding `mapPath`, as the GM offers them; without it players' physical rolls are ignored. */
  rules?: (mapPath: string | null) => OfferedDiceRules;
  /**
   * Whether the GM's own rolls reach players (Atlas's "Show my rolls to players", the `showDiceRolls` rule of its player
   * view): asked at each roll. Without it they do, as before Atlas 0.7 made them private unless shared.
   */
  gmRollsShared?: () => boolean;
  /** The GM's Fear, raised by a player's roll with Fear; without it nothing counts it. */
  fear?: StockFear | null;
  /** The dice of rolls made here; a test hands in its own. */
  die?: RollDie;
}

/** Names a roll of a player's sheet from the GM's own copy of it; null when the player has no such roll there. */
export interface SheetRollLabels {
  rollLabel(player: SessionPlayer, tokenId: string, roll: SheetRollRef): string | null;
  /** The formula of that roll on the GM's copy; without it a thrown sheet roll expects no reroll, so a rerolled die in it is refused. */
  rollFormula?(player: SessionPlayer, tokenId: string, roll: SheetRollRef): string | null;
}

/** Longest name Atlas takes for who rolled (`DiceRollRequest.rolledBy`). */
const MAX_ROLLED_BY = 40;

/** Room left in a message for its envelope. */
const ENVELOPE_BYTES = 1024;

/**
 * The newest entries (the list is newest first) that fit one message. Tagged dice make an entry larger, and the log
 * holds up to 50 of up to 100 dice each: the oldest are left out, as a log a page cannot take at all would show none.
 */
export function fitDiceLog(entries: readonly DiceLogEntry[]): DiceLogEntry[] {
  const encoder = new TextEncoder();
  let bytes = ENVELOPE_BYTES;
  const fitting: DiceLogEntry[] = [];
  for (const entry of entries) {
    bytes += encoder.encode(JSON.stringify(entry)).length + 1;
    if (bytes > MAX_CONTROL_MESSAGE_BYTES) break;
    fitting.push(entry);
  }
  return fitting;
}

/** One logged roll: its entry as anyone gets it, who rolled it, and the token it is named after on one scene. */
interface LoggedRoll {
  entry: DiceLogEntry;
  /** The id of the player who rolled it; null for the GM's. */
  rolledBy: string | null;
  /** The token's name, for the players of the scene (`sceneId`) the GM's view showed it on; null when named after none. */
  token: { sceneId: string; name: string } | null;
  /** What of their sheet it was for: told to its roller only. */
  from?: RollFrom;
}

/** A roll of a player's own as it may be rolled again. */
interface OwnRoll {
  result: DiceRollResult;
  root: string;
  extras: PlayerRollExtras;
  /** The dice of a damage roll, and how they behave. */
  dice: RolledDice | null;
  /** Whether it gave the GM a Fear. */
  raised: boolean;
}

/** The roll being made for a player now: the feed hears it before its maker has it. */
interface Rolling {
  playerId: string;
  name: string;
  extras: PlayerRollExtras;
  dice: RolledDice | null;
  /** The roll it takes the place of. */
  before: OwnRoll | null;
}

/** Whether a roll Atlas tells of is the one being made for a player: under their name, or with the ability folded into it. */
const isOf = (result: DiceRollResult, { name, extras: { abilityName } }: Rolling): boolean =>
  result.rolledBy === name || (abilityName !== undefined && result.rolledBy === foldedRequest({ formula: '', rolledBy: name, abilityName }).rolledBy);

/** An online player's roll carries their name ("GM (player)" for a player called GM). */
function playerName(rolledBy: string): string {
  return rolledBy.trim().toLowerCase() === GM_ROLLER_NAME.toLowerCase() ? `${GM_ROLLER_NAME} (player)` : rolledBy;
}

/** The one die that counts under a name ("Hope"), as Atlas or its API tags it; undefined for none. */
const numberOf = (rolls: readonly HandDie[], name: string): number | undefined =>
  rolls.find((die) => !die.dropped && !die.rerolled && !die.negative && !die.exploded && (die.colorName ?? die.name ?? '').trim().toLowerCase() === name)?.value;

export class DiceHost implements SessionHandler, PlayerRolls {
  private readonly limit = new RateLimit(DICE_LIMITS.rollsPerSecond);
  private readonly lookLimit = new RateLimit(4);
  /** The colours players gave their dice. */
  private readonly looks = new Map<string, DiceLook>();
  /** The GM's latest rolls players were not shown, oldest first. */
  private readonly unshown = new Map<string, DiceRollResult>();
  /** The latest rolls, newest first. */
  private readonly history: LoggedRoll[] = [];
  /** The player whose roll Atlas is rolling now: the feed hears it before `roll` returns, so before its id is known. */
  private rolling: Rolling | null = null;
  /** Each player's last roll of the Duality Dice and their last damage roll, which their abilities may change. */
  private readonly own = new Map<string, { check?: OwnRoll; damage?: OwnRoll }>();
  private readonly stops: Array<() => void> = [];
  private sheets: SheetRollLabels | null = null;
  /** Whether players are offered a board to throw dice on. */
  private board: () => boolean = () => false;

  constructor(private readonly options: DiceHostOptions) {}

  /** The sheets players' physical sheet rolls are named from; without them such a roll is ignored. */
  useSheets(sheets: SheetRollLabels | null): void {
    this.sheets = sheets;
  }

  /** Where players throw dice themselves; without it no result a player states is taken. */
  useBoard(offered: () => boolean): void {
    this.board = offered;
  }

  start(): void {
    if (this.stops.length > 0) return;
    this.stops.push(this.options.session.use(this), this.options.feed.subscribe((result) => this.rolled(result)));
  }

  stop(): void {
    this.stops.splice(0).forEach((stop) => stop());
  }

  /** Every admission, a reconnect or a new tab included, replaces the player's log, worked out for their scene. */
  onAdmitted(player: SessionPlayer): void {
    const entries = fitDiceLog(this.history.map((roll) => this.entryOf(roll, player.playerId)));
    this.options.session.send(player.playerId, { v: 1, type: 'dice-log', entries, replay: true });
  }

  /**
   * The tray always sends dice, so the default roll never fills in a bare modifier here; it still
   * decides which dice are the default dice a crit or a `default` explosion looks at.
   */
  onMessage(player: SessionPlayer, message: ControlMessage): void {
    if (message.type === 'dice-result') {
      this.takeThrown(player, message);
      return;
    }
    if (message.type === 'dice-look') {
      if (this.lookLimit.allow(player.playerId, Date.now())) this.looks.set(player.playerId, message.look);
      return;
    }
    if (message.type !== 'dice-roll') return;
    const formula = playerRollFormula(message.dice, message.modifier);
    if (formula === null) {
      console.warn('[Atlas VTT Connect] A player roll was ignored: Atlas does not roll that formula.');
      return;
    }
    // A side the player chose in the tray goes with the roll, as one from a sheet does.
    this.rollFor(player, formula, message.advantage ? { advantage: message.advantage } : {});
  }

  /**
   * Rolls `formula` for `player` through Atlas, logged under their name and marked theirs, named after the ability of
   * their sheet it was rolled from and with its side (`extras`): its total, or null when it went over their rolls a
   * second or Atlas refused it.
   */
  rollFor(player: SessionPlayer, formula: string, extras: PlayerRollExtras = {}, dice: RolledDice | null = null): number | null {
    if (!this.limit.allow(player.playerId, Date.now())) return null;
    const { reaction: _reaction, from: _from, ...asked } = extras;
    // The map of the player's own scene: what they see, live or parked; none while they have no scene.
    const look = this.looks.get(player.playerId);
    return this.making(player, { extras, dice, before: null }, (label) => this.options.roll({ formula, mapPath: this.mapOf(player), rolledBy: label, ...asked, ...(look ? { look } : {}) }).total);
  }

  rollDice(player: SessionPlayer, dice: RolledDice, extras: PlayerRollExtras): { shown: Array<{ value: number; max: number }> } | null {
    // Plain dice are Atlas's own to roll, in the look the GM gave them.
    if (Object.keys(dice.rules).length === 0) return this.rollFor(player, diceFormulaOf(dice), extras, dice) === null ? null : { shown: [] };
    if (!this.limit.allow(player.playerId, Date.now())) return null;
    return this.making(player, { extras, dice, before: null }, (label) => {
      const roll = rollDamage(dice, this.options.die);
      this.publish(roll, label, extras.abilityName);
      return { shown: roll.rolls.filter((die) => !die.dropped && !die.rerolled) };
    });
  }

  rollChain(player: SessionPlayer, sides: number, extras: PlayerRollExtras): number | null {
    if (!this.limit.allow(player.playerId, Date.now())) return null;
    return this.making(player, { extras, dice: null, before: null }, (label) => {
      const roll = rollChain(sides, this.options.die);
      this.publish(roll, label, extras.abilityName);
      return roll.total;
    });
  }

  rollAgain(player: SessionPlayer, { roll: id, ...asked }: AgainAsked & { roll?: string }, extras: PlayerRollExtras): 'done' | 'busy' | 'none' {
    const before = this.own.get(player.playerId)?.[asked.of === 'damage' ? 'damage' : 'check'];
    if (!before || (id !== undefined && id !== before.result.id)) return 'none';
    const made = rollAgain(before.result, asked, before.dice, this.options.die);
    if (!made) return 'none';
    if (!this.limit.allow(player.playerId, Date.now())) return 'busy';
    const { advantage, ...roll } = made;
    // What it was for stays what it was, and it is named after both: "Finesse (Nimble Fingers)".
    const { abilityName } = before.extras;
    const name = [abilityName, extras.abilityName && abilityName ? `(${extras.abilityName})` : extras.abilityName].filter(Boolean).join(' ');
    const from = before.extras.from ?? extras.from;
    const again: PlayerRollExtras = { ...before.extras, ...(from ? { from: { ...from, again: before.result.id } } : {}) };
    const side = advantage === undefined ? (before.result as { advantage?: unknown }).advantage : advantage;
    const crit = asked.of === 'damage' ? undefined : critOf(this.options.rules?.(this.mapOf(player)) ?? DEFAULT_DICE_RULES, roll.rolls);
    const done = this.making(player, { extras: again, dice: before.dice, before }, (label) => {
      this.publish(roll, label, name || undefined, { ...(side ? { advantage: side } : {}), ...(crit ? { crit: crit === 'success' ? 'high' as const : 'low' as const } : {}) });
      return true;
    });
    return done ? 'done' : 'none';
  }

  lastCheck(player: SessionPlayer): LastCheck | null {
    const check = this.own.get(player.playerId)?.check;
    if (!check) return null;
    const hope = numberOf(check.result.rolls, 'hope');
    const fear = numberOf(check.result.rolls, 'fear');
    return hope === undefined || fear === undefined ? null : { id: check.result.id, root: check.root, hope, fear };
  }

  calm(player: SessionPlayer): boolean {
    const last = this.lastCheck(player);
    const check = this.own.get(player.playerId)?.check;
    if (!last || !check || check.extras.reaction || last.fear <= last.hope) return false;
    if (check.raised) this.changeFear('lower');
    check.raised = false;
    return true;
  }

  private mapOf(player: SessionPlayer): string | null {
    return this.options.projection.slotOf(player.playerId)?.mapPath || null;
  }

  /** Makes a roll as the player's: what the feed hears meanwhile is theirs. Null when it could not be made. */
  private making<T>(player: SessionPlayer, what: Pick<Rolling, 'extras' | 'dice' | 'before'>, make: (label: string) => T): T | null {
    const label = player.name.slice(0, MAX_ROLLED_BY);
    this.rolling = { playerId: player.playerId, name: label, ...what };
    try {
      return make(label);
    } catch (error) {
      // Atlas refuses a formula it cannot roll by throwing; one player's roll must not stop the session's other messages.
      console.warn('[Atlas VTT Connect] A player roll was ignored:', error);
      return null;
    } finally {
      this.rolling = null;
    }
  }

  private publish(roll: HandRoll, label: string, ability: string | undefined, more: object = {}): void {
    this.options.feed.publish(publishedRoll(roll, label, ability, more));
  }

  /**
   * Publishes a player's physical roll into Atlas's log, judged by the rules of the collection holding their scene's
   * map and named after them (and after the ability of their sheet it was thrown for, read from the GM's copy).
   */
  private takeThrown(player: SessionPlayer, message: PhysicalRoll): void {
    const { rules } = this.options;
    if (!rules || !this.board() || !this.limit.allow(player.playerId, Date.now())) return;
    const { sheet } = message;
    const extras: PlayerRollExtras = {
      ...(sheet?.roll.reaction ? { reaction: true } : {}), ...(sheet ? { from: { tokenId: sheet.tokenId, ...(sheet.roll.reaction ? { reaction: true } : {}) } } : {}),
    };
    // A roll the rules refuse, or Atlas does not take, must not stop the session's other messages.
    this.making(player, { extras, dice: null, before: null }, (label) => {
      let ability: string | undefined;
      // The rerolls the roll may hold are those of the sheet roll on the GM's copy; a free roll from the tray holds none.
      let rerolls: RerollExpectation = {};
      if (sheet) {
        const found = this.sheets?.rollLabel(player, sheet.tokenId, sheet.roll) ?? null;
        if (!found) throw new Error('it is for a sheet roll the player does not have');
        ability = found;
        rerolls = rerollExpectation(this.sheets?.rollFormula?.(player, sheet.tokenId, sheet.roll) ?? undefined);
      }
      this.options.feed.publish(physicalRollResult(message, rules(this.mapOf(player)), label, ability, rerolls));
    });
  }

  /** Drops the windows of players who left the session: a reconnect must not reset one. */
  playersChanged(players: readonly SessionPlayer[]): void {
    const known = new Set(players.map((player) => player.playerId));
    this.limit.retain(known);
    this.lookLimit.retain(known);
    for (const playerId of [...this.looks.keys()]) if (!known.has(playerId)) this.looks.delete(playerId);
    for (const playerId of this.own.keys()) if (!known.has(playerId)) this.own.delete(playerId);
  }

  private rolled(result: DiceRollResult): void {
    // The GM's own rolls are private unless the GM shares them; a roll made for a player is always the table's.
    if (!result.rolledBy && !(this.options.gmRollsShared?.() ?? true)) {
      this.unshown.set(result.id, result);
      const [oldest] = this.unshown.keys();
      if (this.unshown.size > DICE_LIMITS.logEntries) this.unshown.delete(oldest!);
      return;
    }
    this.log(result);
  }

  /** Whether players were not shown this roll of the GM's; and what shows it them after all, once. */
  isPrivate(rollId: string): boolean {
    return this.unshown.has(rollId);
  }

  show(rollId: string): boolean {
    const result = this.unshown.get(rollId);
    if (!result) return false;
    this.unshown.delete(rollId);
    this.log(result);
    return true;
  }

  /** The GM's last roll players were not shown; null when there is none. */
  lastPrivate(): string | null {
    return [...this.unshown.keys()].at(-1) ?? null;
  }

  private log(result: DiceRollResult): void {
    // A roll from a player's sheet reads "Anna: Dagger" in the players' log, as Atlas's toast names its ability.
    const ability = result.rolledBy ? result.source?.abilityName?.trim() : undefined;
    const roller = result.rolledBy ? playerName(result.rolledBy) : GM_ROLLER_NAME;
    const logged = diceLogEntry(result, ability ? `${roller}: ${ability}` : roller);
    if (!logged) return;
    const { rolling } = this;
    const rolledBy = rolling && isOf(result, rolling) ? rolling.playerId : null;
    // A set that is not Connect's own, or dice rolled again, may come in other colours than the player's.
    const base = rolledBy === null ? (result.rolledBy ? logged : { ...logged, gm: true as const }) : { ...logged, dice: inLook(logged.dice, this.looks.get(rolledBy)) };
    const { projection } = this.options;
    // D7: a player's roll names the roller's scene while more than one is in use; a GM roll never does.
    const scene = rolledBy !== null && projection.scenesInUse() > 1 ? cleanSceneLabel(projection.slotOf(rolledBy)?.name) : undefined;
    const from = rolledBy === null ? undefined : rolling?.extras.from;
    const roll: LoggedRoll = { entry: scene ? { ...base, scene } : base, rolledBy, token: result.rolledBy ? null : this.tokenOf(result), ...(from ? { from } : {}) };
    this.history.unshift(roll);
    if (this.history.length > DICE_LIMITS.logEntries) this.history.length = DICE_LIMITS.logEntries;
    const { session } = this.options;
    for (const playerId of admitted(session.getPlayers())) {
      session.send(playerId, { v: 1, type: 'dice-log', entries: [this.entryOf(roll, playerId)], replay: false });
    }
    if (rolling && rolledBy !== null) this.remember(rolling, result, dualityOutcome(base.dice));
  }

  /**
   * Keeps a player's roll for the abilities that look back at it. An action roll with Fear gives the GM a Fear, on the
   * counter of the map they are on; one that takes the place of another gives and takes only what it changes.
   */
  private remember({ playerId, extras, dice, before }: Rolling, result: DiceRollResult, outcome: DualityOutcome | null): void {
    const kept: OwnRoll = { result, root: before?.root ?? result.id, extras, dice, raised: before?.raised === true };
    if (!extras.reaction && outcome !== null) {
      if (outcome === 'fear' && !kept.raised) kept.raised = this.changeFear('raise');
      else if (outcome !== 'fear' && kept.raised) {
        this.changeFear('lower');
        kept.raised = false;
      }
    }
    const own = this.own.get(playerId) ?? {};
    this.own.set(playerId, own);
    if (outcome !== null) own.check = kept;
    else if (dice) own.damage = kept;
  }

  private changeFear(how: 'raise' | 'lower'): boolean {
    try {
      return this.options.fear?.[how](this.options.projection.shownSlot()?.tab.viewId ?? null) ?? false;
    } catch (error) {
      // The roll itself is made and told: a counter that cannot be changed must not undo that.
      console.warn("[Atlas VTT Connect] The GM's Fear was not changed:", error);
      return false;
    }
  }

  /**
   * A statblock roll is named after its token only when `tokenId` is a token, with a name, in what the players of the
   * scene the GM's view shows have (hidden, fogged and unnamed tokens, a parked or loading scene and nothing shown are
   * not), worked out when it is rolled. The name is for that scene's players only: an id of one scene names nothing on another.
   */
  private tokenOf(result: DiceRollResult): LoggedRoll['token'] {
    const { source } = result;
    if (source?.type !== 'statblock' || !source.tokenId) return null;
    const shown = this.options.projection.shownSlot();
    const tokens = shown?.lastSent?.tokens ?? {};
    const name = Object.hasOwn(tokens, source.tokenId) ? tokens[source.tokenId]?.name : null;
    return shown && name ? { sceneId: shown.sceneId, name: name.slice(0, DICE_LIMITS.nameLength) } : null;
  }

  /** The roll as `playerId` gets it now (P5): the token's name only on its own scene, "GM" elsewhere; `mine` for its roller. */
  private entryOf(roll: LoggedRoll, playerId: string): DiceLogEntry {
    const { token } = roll;
    const named = token && this.options.projection.slotOf(playerId)?.sceneId === token.sceneId ? { ...roll.entry, name: token.name } : roll.entry;
    const entry = entryFor(named, roll.rolledBy, playerId);
    return roll.from && roll.rolledBy === playerId ? { ...entry, from: roll.from } : entry;
  }
}
