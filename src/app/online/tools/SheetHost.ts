/**
 * Sends each admitted player the sheets of the tokens they control (`token-sheets`): the exact numbers of every
 * resource the token has and its linked stat block, as `atlas-host/src/sheets/sheets.ts` whitelists it. Only to that player, only for
 * tokens they control on their own scene, and never part of its projection. A hero keeps their sheet in the dark, in the
 * fog and while the map is hidden (it says nothing of where they are); one whose token the GM hid has none. Sent on admission,
 * when their assignments change, when they move to another scene, and after each projection of their scene when
 * something on their sheets changed (a hit lowers HP). A scene whose snapshot is not at hand (parked, loading) keeps
 * the sheets its players have.
 *
 * Rolls from a sheet (`sheet-roll`) are found again on the GM's own copy of the stat block (`sheetRollFormula`) and
 * rolled through the dice host as the player's roll, so a player rolls only what their sheet offers. A roll of a sheet
 * the player threw on Tabletop's board is named the same way (`rollLabel`).
 *
 * What else a player does on Atlas's card (`sheet-play`: a box marked, an ability used) is settled by `SheetPlays` and
 * answered with the token's values as they then are (`sheet-state`). Values that change otherwise, the GM's own ticks
 * included, reach a page that has asked for something of the kind the same way, without the sheet; any other page gets
 * its sheets anew, as it did before there was such a message.
 */
import type { Character, ResourceDefinition, SceneSnapshot, TokenEntity } from '@atlas-vtt/api-types';
import type { TokenControl } from '../control/TokenControl';
import type { SessionHandler, SessionPlayer } from '../GmSession';
import type { ControlMessage } from '../protocol';
import { MAX_CONTROL_MESSAGE_BYTES } from '../protocol';
import type { SceneSession } from '../scene/sceneContracts';
import { admitted } from '../scene/slotAudience';
import type { SlotChange, SlotProjection } from '../scene/slotViews';
import { RateLimit } from '../rateLimit';
import { SHEET_LIMITS, sheetColor, signed, type AdvantageSide, sheetRollFormula, sheetRollLabel, type PlayerSheet, type SheetResource, type SheetRollRef, type TokenSheet } from '../../../../packages/atlas-host/src/sheets/sheets';
import type { HeroNumbers } from '../../../connect/heroNumbers';
import type { StockValues } from '../../../connect/stockValues';
import type { PlayerRollExtras, PlayerRolls } from './DiceHost';
import type { GearChange, GearDone } from '../../../connect/heroGear';
import { SheetPlays, type AskedGear, type PlayedToken, type TableNote } from './SheetPlays';
import type { AskRests } from './SheetRests';
import type { FateTold } from '../stage';
import { combinedSide, writtenSide } from '../../../../packages/atlas-shared/src/index';
import { buildPlayerSheet } from '../../../../packages/atlas-host/src/sheets/templateSheets';
import { cardRollFormula, type SheetCard } from '../../../../packages/atlas-host/src/sheets/sheetCards';
import { isCheck, type CardPlay, type PlayRefusal } from '../../../../packages/atlas-host/src/sheets/cardPlay';
import { TRAIT_NAMES, wholeTrait } from '../../../../packages/atlas-host/src/sheets/abilityText';

/** A sheets message stays under this, well inside a control message, with room for the envelope. */
const SHEETS_BUDGET_BYTES = Math.floor(MAX_CONTROL_MESSAGE_BYTES * 0.75);
/** How long a stat block read stays fresh without a change heard from the statblock plugin. */
const SHEET_CACHE_MS = 30_000;
/** Things a player may do on their sheets per second besides rolling: boxes are tapped quickly, one after the other. */
const PLAYS_PER_SECOND = 20;

type SheetPlayMessage = Extract<ControlMessage, { type: 'sheet-play' }>;

export interface SheetHostOptions {
  session: SceneSession;
  control: TokenControl;
  projection: Pick<SlotProjection, 'slotOf' | 'shownSnapshot' | 'audience' | 'onSlotChange' | 'watchLive'>;
  /** The resources of the collection holding the map at `mapPath`. */
  resources(mapPath: string | null): readonly ResourceDefinition[];
  /** The creature a token links (Fantasy Statblocks' shape, or a templated note's `TemplatedStatblock`), or null: none linked, or it cannot be read. */
  readStatblock(token: Character): unknown;
  /** Atlas's card of the token's stat block (`sheetCards.ts`); null or undefined where there is none (yet). */
  readCard?(token: Character): SheetCard | null | undefined;
  /** Calls `listener` when stat blocks may read differently (the statblock plugin updated); returns the stop. */
  onStatblocksChanged?(listener: () => void): () => void;
  /** Rolls a formula as the player's roll, named after the ability it was rolled from and with its side: its total, null when refused. Without it sheets offer no rolls. */
  rollFor?(player: SessionPlayer, formula: string, extras?: PlayerRollExtras): number | null;
  /** Rolls no formula says, and a player's last roll changed; without it the abilities that ask for one do nothing. */
  rolls?: PlayerRolls | null;
  /** Writes a token's values in the GM's Atlas; without it a sheet is only read and rolled from. */
  values?: StockValues | null;
  /** The numbers heroes keep beside their abilities; without it they hold for the session. */
  kept?: HeroNumbers | null;
  /** Changes what the hero of a token owns in their note; null where that did not happen. Without it nothing is put on, away or used up. */
  changeGear?(token: Character, change: GearChange): Promise<GearDone | null>;
  /** Tells the GM what a player used that no roll shows. */
  notify?(message: string): void;
  /** Writes the same in the GM's table log, where it stays. */
  log?(note: TableNote): void;
  /** What the GM's note says a condition does; null where it says nothing. */
  conditionText?(name: string): string | null;
  /** Asks the GM whether heroes may rest. */
  askRests?: AskRests | null;
  /** Shows a hero's death move to everyone. */
  tellFate?(fate: FateTold): void;
  now?: () => number;
}

const isCharacter = (token: TokenEntity | undefined): token is Character => token?.kind === 'character';

/** A roll's formula without the side written last (`1d20+5 adv`), and that side (Atlas 0.18's `writtenSide`). */
function withoutWrittenSide(written: string): { formula: string; written: AdvantageSide | null } {
  const { formula, side } = writtenSide(written);
  return { formula, written: side };
}

function displayName(token: Character): string | null {
  const name = typeof token.name === 'string' ? token.name.trim() : '';
  if (name) return name.slice(0, SHEET_LIMITS.name);
  const statblockName = typeof token.statblockName === 'string' ? token.statblockName.trim() : '';
  return statblockName ? statblockName.slice(0, SHEET_LIMITS.name) : null;
}

/** The stat block a token links, as one name for every token of it; empty for none. */
function linkOf(token: Character): string {
  if (typeof token.statblockPath === 'string' && token.statblockPath) return token.statblockPath;
  return typeof token.statblockName === 'string' ? `name:${token.statblockName}` : '';
}

/** What of a sheet changes as the hero is played: it goes on its own where only this did. */
const valuesText = ({ resources, state }: TokenSheet): string => JSON.stringify([resources, state]);
const restText = (entries: readonly TokenSheet[]): string => JSON.stringify(entries.map(({ resources: _resources, state: _state, ...rest }) => rest));

/** The token's numbers for every resource of the collection it has a value for. */
function resourcesOf(token: Character, definitions: readonly ResourceDefinition[]): SheetResource[] {
  const values = typeof token.resources === 'object' && token.resources !== null ? token.resources as Record<string, unknown> : {};
  const found: SheetResource[] = [];
  for (const definition of definitions) {
    const value = values[definition.key] as { current?: unknown; max?: unknown } | undefined;
    const max = typeof value?.max === 'number' && Number.isFinite(value.max) ? value.max : null;
    const current = definition.direction === 'static' ? max : typeof value?.current === 'number' && Number.isFinite(value.current) ? value.current : null;
    if (max === null || current === null) continue;
    const color = sheetColor(definition.color);
    found.push({ name: definition.name.slice(0, 60), current, max, ...(color ? { color } : {}) });
    if (found.length >= SHEET_LIMITS.resources) break;
  }
  return found;
}

/**
 * Keeps a list of sheets inside the budget: the largest cards go first (their text sheet stays), then the longest
 * stat blocks lose their sections, then their stat block.
 */
function fitSheets(entries: TokenSheet[]): TokenSheet[] {
  const size = (list: TokenSheet[]): number => new TextEncoder().encode(JSON.stringify(list)).length;
  let fitted = entries;
  while (size(fitted) > SHEETS_BUDGET_BYTES && fitted.some((entry) => entry.card)) {
    const cardBytes = fitted.map((entry) => (entry.card ? JSON.stringify(entry.card).length : -1));
    const largest = cardBytes.indexOf(Math.max(...cardBytes));
    fitted = fitted.map((entry, index) => {
      if (index !== largest) return entry;
      const { card: _card, ...rest } = entry;
      return rest;
    });
  }
  while (size(fitted) > SHEETS_BUDGET_BYTES) {
    const largest = fitted.reduce<{ index: number; bytes: number }>((best, entry, index) => {
      const bytes = entry.sheet ? JSON.stringify(entry.sheet).length : 0;
      return bytes > best.bytes ? { index, bytes } : best;
    }, { index: -1, bytes: 0 });
    if (largest.index < 0) return fitted.slice(0, Math.max(0, fitted.length - 1));
    fitted = fitted.map((entry, index) => {
      if (index !== largest.index || !entry.sheet) return entry;
      return entry.sheet.sections.length > 0 ? { ...entry, sheet: { ...entry.sheet, sections: entry.sheet.sections.slice(0, -1) } } : { ...entry, sheet: null };
    });
  }
  return fitted;
}

export class SheetHost implements SessionHandler {
  private readonly stops: Array<() => void> = [];
  /** What each player was sent last (its JSON), so a projection that changes nothing for them sends nothing: the sheets, and each one's values. */
  private readonly sent = new Map<string, { rest: string; values: Map<string, string> }>();
  /** Players whose page takes a sheet's values on their own (`sheet-state`): it has sent a `sheet-play`, or a roll with something added. */
  private readonly takesValues = new Set<string>();
  /** The values of each player's tokens as last seen in the GM's store, to tell when one changed. */
  private readonly seen = new Map<string, readonly unknown[]>();
  /** The player whose request is being settled: they are told once, with the answer. */
  private answering: string | null = null;
  private readonly plays: SheetPlays;
  /** Heroes whose note is being changed: one thing at a time. */
  private readonly changing = new Set<string>();
  private readonly cache = new Map<string, { at: number; sheet: PlayerSheet | null }>();
  private readonly limit = new RateLimit(SHEET_LIMITS.rollsPerSecond);
  private readonly playLimit = new RateLimit(PLAYS_PER_SECOND);
  /** Requests too many a player is still told about. */
  private readonly busyLimit = new RateLimit(5);

  constructor(private readonly options: SheetHostOptions) {
    this.plays = new SheetPlays({
      values: options.values ?? null, rolls: options.rolls ?? null, kept: options.kept ?? null,
      ...(options.rollFor ? { rollFor: (player, formula, extras) => options.rollFor!(player, formula, extras) } : {}),
      ...(options.notify ? { notify: (message) => options.notify!(message) } : {}),
      ...(options.log ? { log: (note) => options.log!(note) } : {}),
      askRests: options.askRests ?? null, tellFate: (fate) => options.tellFate?.(fate),
      tokenNow: (playerId, tokenId) => {
        const token = this.playedToken(playerId, tokenId);
        return 'reason' in token ? null : token;
      },
      changed: (playerId) => this.sendIfChanged(playerId),
      now: () => this.now(),
    });
  }

  start(): void {
    if (this.stops.length > 0) return;
    const { session, control, projection } = this.options;
    this.stops.push(
      session.use(this),
      control.onChange((playerIds) => playerIds.forEach((playerId) => this.sendIfChanged(playerId))),
      projection.onSlotChange((change) => this.slotChanged(change)),
      // Values players do not see of a token change no projection of their scene, but their own sheet.
      projection.watchLive((sceneId, snapshot) => this.liveChanged(sceneId, snapshot)),
    );
    const stopStatblocks = this.options.onStatblocksChanged?.(() => {
      this.cache.clear();
      for (const playerId of admitted(session.getPlayers())) this.sendIfChanged(playerId);
    });
    if (stopStatblocks) this.stops.push(stopStatblocks);
  }

  stop(): void {
    this.stops.splice(0).forEach((stop) => stop());
    this.sent.clear();
    this.takesValues.clear();
    this.seen.clear();
    this.cache.clear();
    this.changing.clear();
    this.plays.forget();
  }

  onAdmitted(player: SessionPlayer): void {
    // A reconnect or a new tab has none of what was sent before.
    this.onGone(player);
    this.sendIfChanged(player.playerId);
  }

  onGone(player: SessionPlayer): void {
    this.sent.delete(player.playerId);
    this.takesValues.delete(player.playerId);
    this.seen.delete(player.playerId);
  }

  onMessage(player: SessionPlayer, message: ControlMessage): void {
    if (message.type === 'sheet-play') this.play(player, message);
    if (message.type !== 'sheet-roll' || !this.options.rollFor || !this.options.control.controls(player.playerId, message.tokenId)) return;
    const added = message.roll.with;
    if (added) this.takesValues.add(player.playerId);
    if (!this.limit.allow(player.playerId, this.now())) {
      if (added && this.busyLimit.allow(player.playerId, this.now())) this.refuse(player.playerId, message.tokenId, { reason: 'busy' });
      return;
    }
    const found = this.sheetRoll(player, message.tokenId, message.roll);
    if (!found) return;
    // A side written into the text (`+5 adv`, Atlas 0.18) and the one the player asked for with Shift or Alt: opposite sides cancel.
    // The word goes with the roll as its side, not in the formula, so an Atlas before 0.18 (which does not read it) rolls it too.
    const side = combinedSide(found.written, message.roll.side ?? null);
    const token = this.playedToken(player.playerId, message.tokenId);
    const reaction = message.roll.reaction ? { reaction: true as const } : {};
    // Told as the roll's name, a hero's trait is written out; a D&D sheet keeps its STR.
    const label = found.label && !('reason' in token) && token.play.duality ? wholeTrait(found.label) : found.label;
    const extras: PlayerRollExtras = {
      ...(label ? { abilityName: label } : {}), ...(side ? { advantage: side } : {}), ...reaction,
      // On a sheet that is played from, what the roll may bring is read off it.
      ...('reason' in token ? {} : { from: { tokenId: message.tokenId, ...reaction } }),
    };
    const trait = isCheck(found.formula) ? TRAIT_NAMES.find((name) => name === wholeTrait(found.label).toLowerCase()) : undefined;
    const boon = !('reason' in token) && this.plays.hasBoon(token, trait);
    if ((!added && !boon) || !isCheck(found.formula)) this.options.rollFor(player, found.formula, extras);
    else {
      const refusal = 'reason' in token ? token : this.plays.roll(player, token, found.formula, extras, added ?? { bonuses: [] }, trait);
      if (refusal) this.refuse(player.playerId, message.tokenId, refusal);
    }
    // Damage paid for ahead holds for one attack: a sheet that showed it does no more.
    if (this.takesValues.has(player.playerId)) this.sendIfChanged(player.playerId);
  }

  /** Does what a player asks of their sheet and answers them: the values as they are now, or why it was not done. */
  private play(player: SessionPlayer, { tokenId, play, seq }: SheetPlayMessage): void {
    const { playerId } = player;
    this.takesValues.add(playerId);
    if (!this.playLimit.allow(playerId, this.now())) {
      // Nothing is worked out for a request too many.
      if (this.busyLimit.allow(playerId, this.now())) this.refuse(playerId, tokenId, { reason: 'busy' }, seq);
      return;
    }
    const token = this.playedToken(playerId, tokenId);
    if (play.kind === 'gear' && !('reason' in token)) {
      void this.gear(player, token, play, seq);
      return;
    }
    let refusal: PlayRefusal | null;
    this.answering = playerId;
    try {
      refusal = 'reason' in token ? token : this.plays.apply(player, token, play);
    } catch (error) {
      console.warn('[Atlas VTT Connect] Something a player did on their sheet was ignored:', error);
      refusal = { reason: 'no' };
    } finally {
      this.answering = null;
    }
    if (refusal) this.refuse(playerId, tokenId, refusal, seq);
    this.sendIfChanged(playerId, refusal ? undefined : { tokenId, seq });
  }

  /** Changes the hero's gear in their note, then does what follows from it; the player is answered once both are done. */
  private async gear(player: SessionPlayer, token: PlayedToken, asked: AskedGear, seq: number): Promise<void> {
    const { playerId } = player;
    const { tokenId, hero } = token;
    const { options } = this;
    const change = options.changeGear ? (token: Character, asked: GearChange): Promise<GearDone | null> => options.changeGear!(token, asked) : null;
    const character = this.sceneOf(playerId)?.snapshot.objects.tokens[tokenId];
    let refusal: PlayRefusal | null = change && isCharacter(character) ? this.plays.mayGear(token, asked) : { reason: 'no' };
    if (!refusal && this.changing.has(hero)) refusal = { reason: 'busy' };
    if (!refusal && change && isCharacter(character)) {
      this.changing.add(hero);
      try {
        const done = await change(character, asked.do === 'wear' ? { do: 'wear', item: asked.item, away: asked.away ?? [] } : { do: asked.do, item: asked.item });
        // The values may have changed while the note was written.
        const now = this.playedToken(playerId, tokenId);
        const held: PlayedToken = 'reason' in now ? token : { ...token, values: now.values, viewId: now.viewId, mapPath: now.mapPath };
        this.answering = playerId;
        refusal = done ? this.plays.geared(player, held, asked, done) : { reason: 'no' };
        this.answering = null;
        if (refusal && done && asked.do === 'spend') await change(character, { do: 'give', cells: done.thing.cells });
      } catch (error) {
        console.warn('[Atlas VTT Connect] A change of a hero\u2019s gear was not finished:', error);
        refusal = { reason: 'no' };
      } finally {
        this.answering = null;
        this.changing.delete(hero);
      }
    }
    if (this.stops.length === 0) return;
    if (refusal) this.refuse(playerId, tokenId, refusal, seq);
    this.sendIfChanged(playerId, refusal ? undefined : { tokenId, seq });
  }

  private refuse(playerId: string, tokenId: string, refusal: PlayRefusal, seq?: number): void {
    this.options.session.send(playerId, { v: 1, type: 'sheet-refused', tokenId, refusal, ...(seq === undefined ? {} : { seq }) });
  }

  /** The token as its player acts for it now, by the GM's own copy of its card; else why they cannot. */
  private playedToken(playerId: string, tokenId: string): PlayedToken | PlayRefusal {
    if (!this.options.control.controls(playerId, tokenId)) return { reason: 'no' };
    const scene = this.sceneOf(playerId);
    if (!scene) return { reason: 'not-held' };
    const token = scene.snapshot.objects.tokens[tokenId];
    const play = isCharacter(token) && !token.isHidden ? this.cardOf(token)?.play : undefined;
    return play ? this.playedOf(tokenId, token as Character, play, scene) : { reason: 'no' };
  }

  private playedOf(tokenId: string, token: Character, play: CardPlay, { viewId, mapPath }: { viewId: string; mapPath: string }): PlayedToken {
    return { tokenId, hero: linkOf(token) || `token:${tokenId}`, play, values: token.resources, viewId, mapPath,
      shown: { path: token.imagePath || null, name: displayName(token) ?? '', ring: token.showRing === false ? null : token.ringColor || '#ffffff' } };
  }

  /**
   * The ability a roll of `player`'s sheet is named after, from the GM's own copy of it; null when they have no such
   * roll, or it is not one to throw: what a roll adds of the sheet is paid for where it is rolled.
   */
  rollLabel(player: SessionPlayer, tokenId: string, roll: SheetRollRef): string | null {
    return roll.with || roll.kind === 'plain' ? null : this.sheetRoll(player, tokenId, roll)?.label ?? null;
  }

  /** The formula of a roll of `player`'s sheet, from the GM's own copy of it (the rerolls it throws are judged by this, never by the message); null when they have no such roll. */
  rollFormula(player: SessionPlayer, tokenId: string, roll: SheetRollRef): string | null {
    return this.sheetRoll(player, tokenId, roll)?.formula ?? null;
  }

  /**
   * A roll of the sheet of a token `player` controls, found again on the GM's own copy: its
   * formula and the ability it is named after. Null when the player has no such roll.
   */
  private sheetRoll(player: SessionPlayer, tokenId: string, ref: SheetRollRef): { formula: string; written: AdvantageSide | null; label: string } | null {
    if (!this.options.control.controls(player.playerId, tokenId)) return null;
    const scene = this.sceneOf(player.playerId);
    const token = scene?.snapshot.objects.tokens[tokenId];
    if (!scene || !isCharacter(token) || token.isHidden) return null;
    if (ref.kind === 'plain') return { formula: signed(ref.modifier), written: null, label: '' };
    if (ref.kind === 'card') {
      // The card the player was sent last, as the GM's Atlas drew it: a roll is its formula, never the player's.
      const card = this.cardOf(token);
      const roll = card ? card.rolls[ref.index] : undefined;
      const formula = card ? cardRollFormula(card, ref.index, ref.text) : null;
      if (!roll || !formula) return null;
      return { ...withoutWrittenSide(formula), label: (roll.label || displayName(token) || 'Roll').slice(0, SHEET_LIMITS.name) };
    }
    // Read afresh: the roll is what the stat block says now.
    const sheet = buildPlayerSheet(this.read(token), displayName(token));
    const formula = sheet ? sheetRollFormula(sheet, ref) : null;
    if (!sheet || !formula) return null;
    return { ...withoutWrittenSide(formula), label: sheetRollLabel(sheet, ref).slice(0, SHEET_LIMITS.name) };
  }

  playersChanged(players: readonly SessionPlayer[]): void {
    const known = new Set(players.map((player) => player.playerId));
    this.limit.retain(known);
    this.playLimit.retain(known);
    this.plays.retain(known);
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private slotChanged(change: SlotChange): void {
    if (change.kind === 'moved') this.sendIfChanged(change.playerId);
    else if (change.kind === 'projected') {
      // The hub tells its listeners just before it sends the projection: the sheets go right after it.
      const { sceneId } = change.slot;
      void Promise.resolve().then(() => {
        for (const playerId of this.options.projection.audience(sceneId)) this.sendIfChanged(playerId);
      });
    }
  }

  /** Something changed on the map the GM's view holds: the players whose own tokens' values did are told. */
  private liveChanged(sceneId: string, snapshot: SceneSnapshot | null): void {
    if (!snapshot) return;
    for (const playerId of this.options.projection.audience(sceneId)) {
      const values = this.options.control.tokensOf(playerId).map((tokenId): unknown => {
        const token = snapshot.objects.tokens[tokenId];
        return isCharacter(token) ? token.resources : undefined;
      });
      const before = this.seen.get(playerId);
      if (before?.length === values.length && before.every((value, index) => value === values[index])) continue;
      this.seen.set(playerId, values);
      if (playerId !== this.answering) this.sendIfChanged(playerId);
    }
  }

  /** The player's scene as the GM has it now; null while it is not at hand. */
  private sceneOf(playerId: string): { snapshot: SceneSnapshot; mapPath: string; viewId: string } | null {
    const slot = this.options.projection.slotOf(playerId);
    if (!slot?.lastSent) return null;
    const snapshot = this.options.projection.shownSnapshot(slot.sceneId);
    return snapshot ? { snapshot, mapPath: slot.mapPath, viewId: slot.tab.viewId } : null;
  }

  private read(token: Character): unknown {
    try {
      return this.options.readStatblock(token);
    } catch (error) {
      console.warn('[Atlas VTT Connect] Could not read a stat block for a player:', error);
      return null;
    }
  }

  private sheetOf(token: Character): PlayerSheet | null {
    const key = linkOf(token);
    if (!key) return null;
    const cached = this.cache.get(key);
    if (cached && this.now() - cached.at < SHEET_CACHE_MS) return cached.sheet;
    const sheet = buildPlayerSheet(this.read(token), displayName(token));
    this.cache.set(key, { at: this.now(), sheet });
    return sheet;
  }

  private cardOf(token: Character): SheetCard | null {
    try {
      const card = this.options.readCard?.(token) ?? null;
      if (!card?.play || this.options.values) return card;
      // Where nothing can be kept, nothing is offered: the card is read and rolled from.
      const { play: _play, ...rest } = card;
      return rest;
    } catch (error) {
      console.warn('[Atlas VTT Connect] Could not read a stat block card for a player:', error);
      return null;
    }
  }

  /** The player's sheets now; null while their scene is not at hand (they keep what they have). */
  private sheetsOf(playerId: string): TokenSheet[] | null {
    const controlled = this.options.control.tokensOf(playerId);
    if (controlled.length === 0) return [];
    const scene = this.sceneOf(playerId);
    if (!scene) return null;
    const definitions = this.options.resources(scene.mapPath || null);
    const entries: TokenSheet[] = [];
    // A hero whose Stress is full is Vulnerable without the GM marking it: their page says so, and what that does.
    const vulnerable = this.options.conditionText?.('Vulnerable')?.slice(0, SHEET_LIMITS.vulnerable);
    for (const tokenId of controlled) {
      const token = scene.snapshot.objects.tokens[tokenId];
      if (!isCharacter(token) || token.isHidden) continue;
      const card = this.cardOf(token);
      const state = card?.play ? this.plays.stateOf(this.playedOf(tokenId, token, card.play, scene)) : null;
      entries.push({
        tokenId, name: displayName(token), resources: resourcesOf(token, definitions), sheet: this.sheetOf(token), ...(card ? { card } : {}), ...(state ? { state } : {}), ...(vulnerable && card?.play?.duality ? { vulnerable } : {}),
      });
      if (entries.length >= SHEET_LIMITS.tokens) break;
    }
    return fitSheets(entries);
  }

  /** Sends a player what changed on their sheets; `answer`: their request, answered with its token's values whether they changed or not. */
  private sendIfChanged(playerId: string, answer?: { tokenId: string; seq: number }): void {
    const entries = this.sheetsOf(playerId);
    if (entries === null) return;
    const { session } = this.options;
    const before = this.sent.get(playerId);
    const rest = restText(entries);
    const values = new Map(entries.map((entry) => [entry.tokenId, valuesText(entry)]));
    this.sent.set(playerId, { rest, values });
    const changed = entries.filter((entry) => before?.values.get(entry.tokenId) !== values.get(entry.tokenId));
    const onlyValues = before?.rest === rest;
    if (!onlyValues || (changed.length > 0 && !this.takesValues.has(playerId))) session.send(playerId, { v: 1, type: 'token-sheets', entries });
    for (const { tokenId, resources, state } of entries) {
      const answers = answer?.tokenId === tokenId;
      if (!state || !(answers || (onlyValues && this.takesValues.has(playerId) && changed.some((entry) => entry.tokenId === tokenId)))) continue;
      session.send(playerId, { v: 1, type: 'sheet-state', tokenId, resources, state, ...(answers ? { seq: answer.seq } : {}) });
    }
  }
}
