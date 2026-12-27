/**
 * Settles what players do on their own sheets besides a plain roll (`sheet-play`, and a roll that adds an Experience):
 * always on the GM's own copy of the card and the values the GM's Atlas has for the token now, by the rules the page
 * shows them (`cardPlay.ts`), so a player pays what it costs and only where they can. Nothing is paid for a roll that
 * was not made. How often a limit ("once per rest") was used is remembered for the session only, by the hero's note, so
 * it holds on every map; a rest the sheet shows as taken gives those back, and so does the player's own tap. The numbers
 * a hero keeps beside their abilities outlast it (`heroNumbers.ts`).
 */
import {
  boonsFor, boonText, dealsDamage, diceFormulaOf, fitsKeep, gained, keptNumber, keptOf, mostOf, payable, rolledDice, settle, settleBonuses, settleUse, trackFor, useText, withBonuses,
  type CardBonus, type CardBoon, type CardItem, type CardPlay, type CardState, type CardUse, type PaidDamage, type PlayRefusal, type RollFrom, type RollWith, type SheetPlay,
} from '../../../../packages/atlas-host/src/sheets/cardPlay';
import { blazes } from '../../../../packages/atlas-host/src/sheets/cardDeath';
import { restsTrack } from '../../../../packages/atlas-host/src/sheets/cardRest';
import type { RestKind } from '../../../../packages/atlas-host/src/sheets/restMoves';
import type { TraitName, UsePeriod } from '../../../../packages/atlas-host/src/sheets/abilityText';
import type { GearDone } from '../../../connect/heroGear';
import { heroNumbers, type HeroNumbers } from '../../../connect/heroNumbers';
import type { StockValues } from '../../../connect/stockValues';
import type { SessionPlayer } from '../GmSession';
import { RateLimit } from '../rateLimit';
import type { PlayerRollExtras, PlayerRolls } from './DiceHost';
import type { FateTold } from '../stage';
import { SheetDeaths } from './SheetDeaths';
import { SheetRests, type AskRests } from './SheetRests';

/** A token a player acts for: what its card offers, and where its values are kept. */
/** Something a player's hero did that no roll shows, for the GM's table log. */
export interface TableNote {
  /** Who: the player's name, as rolls carry it. */
  name: string;
  text: string;
  /** Their hero's token, whose picture stands beside it, and the map it is on. */
  tokenId?: string;
  mapPath?: string;
}

export interface PlayedToken {
  tokenId: string;
  /** What its limits are remembered by: the note it is of. */
  hero: string;
  play: CardPlay;
  /** The token's kept values (`resources`), as the GM's map has them. */
  values: unknown;
  viewId: string;
  mapPath: string;
  /** What the table sees of the hero: the vault path of their art, their name and their ring. */
  shown?: { path: string | null; name: string; ring: string | null };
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
  /** Writes the same in the GM's table log, where it stays. */
  log?(note: TableNote): void;
  /** Asks the GM whether heroes may rest; without it none can from their sheet. */
  askRests?: AskRests | null;
  /** Shows a hero's death move to everyone. */
  tellFate?(fate: FateTold): void;
  /** The token as it is now, for what the GM allows later; null where its player cannot act for it. */
  tokenNow?(playerId: string, tokenId: string): PlayedToken | null;
  /** The player's sheet changed without a request of theirs. */
  changed?(playerId: string): void;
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
  /** Of a thing used up: it is not on the sheet any more, so what its dice bring is settled at once. */
  item?: true;
}

/** What is asked of a hero's gear. */
export type AskedGear = Extract<SheetPlay, { kind: 'gear' }>;
/** Most bonuses for a while a hero may have. */
const MOST_BOONS = 12;

export class SheetPlays {
  /** How often each limit was used, by hero and the limit's id. */
  private readonly used = new Map<string, Map<string, number>>();
  /** Short rests left as last seen, by hero, and on which token: the hero's token on another map says nothing of a rest. */
  private readonly rests = new Map<string, { on: string; left: number }>();
  /** The last rests, by hero: the short rests left before each, and what was used up then. */
  private readonly beforeRest = new Map<string, Array<{ left: number; used: Map<string, number>; boons: CardBoon[]; at: number }>>();
  /** Bonuses from things used up, by hero. */
  private readonly boons = new Map<string, CardBoon[]>();
  private boonsMade = 0;
  /** Damage paid for ahead, by hero. */
  private readonly paid = new Map<string, Paid[]>();
  private readonly saying = new RateLimit(3);
  private readonly numbers: HeroNumbers;
  private readonly resting: SheetRests;
  private readonly dying: SheetDeaths;

  constructor(private readonly options: SheetPlaysOptions) {
    this.numbers = options.kept ?? heroNumbers();
    this.resting = new SheetRests({
      ask: options.askRests ?? null,
      tokenNow: (playerId, tokenId) => options.tokenNow?.(playerId, tokenId) ?? null,
      stateOf: (token) => this.stateOf(token),
      keep: (token, marks) => this.keep(token, marks) === null,
      canKeep: (token, marks) => this.canKeep(token, marks),
      roll: (player, formula, extras) => this.rolls(player, formula, extras),
      over: ({ hero, play }, rest) => this.restOver(hero, play, rest),
      say: (player, text) => this.say(player, text),
      changed: (playerId) => options.changed?.(playerId),
    });
    this.dying = new SheetDeaths({
      stateOf: (token) => this.stateOf(token),
      roll: (player, formula, extras) => this.rolls(player, formula, extras),
      rolls: options.rolls ?? null,
      tell: (fate) => options.tellFate?.(fate),
      say: (player, text, token) => this.say(player, text, token),
    });
  }

  /** Whoever is not at the table any more waits for no rest. */
  retain(known: ReadonlySet<string>): void {
    this.resting.retain(known);
  }

  forget(): void {
    this.used.clear();
    this.rests.clear();
    this.beforeRest.clear();
    this.paid.clear();
    this.boons.clear();
    this.resting.forget();
    this.dying.forget();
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
    const boons = this.boons.get(hero) ?? [];
    const rest = this.resting.restOf(hero);
    const death = this.dying.deathOf(token, { marks });
    return { marks, ...(used.length > 0 ? { used: Object.fromEntries(used) } : {}), ...(kept.length > 0 ? { kept: Object.fromEntries(kept) } : {}), ...(next ? { next } : {}), ...(boons.length > 0 ? { boons: [...boons] } : {}), ...(rest ? { rest } : {}), ...(death ? { death } : {}) };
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
    const track = restsTrack(play);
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
      this.boons.set(hero, last.boons);
      return;
    }
    const used = this.used.get(hero);
    recent.push({ left: before, used: new Map(used), boons: this.boons.get(hero) ?? [], at: now });
    this.restOver(hero, play, left < before ? 'short' : left === track.max ? 'long' : null);
  }

  /** What a rest ends and gives back; null for one that is neither short nor long. */
  private restOver(hero: string, play: CardPlay, rest: RestKind | null): void {
    this.boons.set(hero, (this.boons.get(hero) ?? []).filter(({ until }) => until !== 'rest'));
    const over: ReadonlySet<UsePeriod> = new Set<UsePeriod>(rest === 'short' ? ['rest'] : rest === 'long' ? ['rest', 'long-rest'] : []);
    const used = this.used.get(hero);
    for (const { limit } of play.uses) if (limit && over.has(limit.per)) used?.delete(limit.id);
  }

  /** Does what the player asks; null when done, else why not. The GM hears of it when a hero's last Stress is marked. */
  apply(player: SessionPlayer, token: PlayedToken, asked: SheetPlay): PlayRefusal | null {
    const stress = token.play.duality ? trackFor(token.play, 'stress') : undefined;
    const left = stress ? payable(stress, this.stateOf(token)) : 0;
    const refusal = this.act(player, token, asked);
    const now = stress && left > 0 ? this.options.tokenNow?.(player.playerId, token.tokenId) : null;
    if (stress && now && payable(stress, this.stateOf(now)) === 0) this.say(player, `${player.name}: Stress is full, so their hero is Vulnerable.`, token);
    return refusal;
  }

  private act(player: SessionPlayer, token: PlayedToken, asked: SheetPlay): PlayRefusal | null {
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
      case 'drop': {
        const boons = this.boons.get(token.hero) ?? [];
        if (!boons.some(({ id }) => id === asked.boon)) return { reason: 'no' };
        this.boons.set(token.hero, boons.filter(({ id }) => id !== asked.boon));
        return null;
      }
      case 'rest': return this.resting.apply(player, token, asked);
      case 'death': return this.dying.apply(player, token, asked);
      // The hero's note is changed first (`mayGear`, `geared`).
      case 'gear': return { reason: 'no' };
    }
  }

  // ── Gear ───────────────────────────────────────────────────────────────

  /** Why this cannot be done with the hero's gear now; null where it can, once their note is changed. */
  mayGear(token: PlayedToken, asked: AskedGear): PlayRefusal | null {
    const item = token.play.gear?.find(({ id }) => id === asked.item);
    if (!item || (asked.do === 'stow') !== (item.worn === true) || (asked.do === 'spend') !== (item.kind === 'item')) return { reason: 'no' };
    if (!this.options.values?.holds(token.viewId, token.mapPath, token.tokenId)) return { reason: 'not-held' };
    if (asked.do === 'wear' && asked.danger) {
      const settled = settle(token.play, this.stateOf(token), [{ of: 'stress', amount: 1 }], []);
      return 'refused' in settled ? settled.refused : null;
    }
    if (asked.do !== 'spend') return null;
    const way = this.wayOf(item, asked);
    if (!way) return { reason: 'no' };
    let state = this.stateOf(token);
    for (const use of way) {
      const settled = settleUse(token.play, use, state, this.amountOf(token, use, asked, state));
      if ('refused' in settled) return settled.refused;
      state = { ...state, marks: { ...state.marks, ...settled.marks } };
    }
    return null;
  }

  /** The uses of the way picked; none for a thing whose words say it all, null where there is no such way or it is not used up. */
  private wayOf(item: CardItem, asked: Extract<AskedGear, { do: 'spend' }>): readonly CardUse[] | null {
    if (!item.ways) return null;
    return item.ways.length === 0 ? [] : item.ways[asked.way ?? 0] ?? null;
  }

  private amountOf({ play }: PlayedToken, use: CardUse, asked: { amount?: number }, state: CardState): number {
    return Math.max(1, Math.min(asked.amount ?? 1, mostOf(play, use, state) ?? 1));
  }

  /** What follows from a change of the hero's gear, once their note has it (`token` as it was asked for); a refusal only where nothing was done yet. */
  geared(player: SessionPlayer, token: PlayedToken, asked: AskedGear, done: GearDone): PlayRefusal | null {
    const item = token.play.gear?.find(({ id }) => id === asked.item);
    if (!item) return { reason: 'no' };
    if (asked.do === 'spend') return this.spend(player, token, item, asked, done.left ?? 0);
    this.keepArmor(token, done);
    if (asked.do === 'wear' && asked.danger) {
      const settled = settle(token.play, this.stateOf(token), [{ of: 'stress', amount: 1 }], []);
      if (!('refused' in settled)) this.keep(token, settled.marks);
    }
    this.say(player, `${player.name}: ${asked.do === 'wear' ? 'equipped' : 'put away'} ${item.name}`, token);
    return null;
  }

  /** The Armor Slots marked stay with their armor: put on again, it has them still. */
  private keepArmor({ hero, values, viewId, mapPath, tokenId }: PlayedToken, { armor }: GearDone): void {
    if (!armor) return;
    const { key, counts, before, after, off, on } = armor;
    const value = isObject(values) ? values[key] : undefined;
    const kept = isObject(value) ? value.current : undefined;
    const current = typeof kept === 'number' && Number.isFinite(kept) ? Math.max(0, Math.min(before, Math.round(kept))) : counts === 'down' ? before : 0;
    let marked = counts === 'down' ? before - current : current;
    if (off !== undefined || on !== undefined) {
      if (off !== undefined) this.numbers.set(hero, `armor-slots:${off}`, marked);
      marked = on === undefined ? 0 : this.numbers.of(hero)[`armor-slots:${on}`] ?? 0;
    }
    marked = Math.min(marked, after);
    this.options.values?.write(viewId, mapPath, tokenId, { [key]: { current: counts === 'down' ? after - marked : marked, max: after } });
  }

  private spend(player: SessionPlayer, token: PlayedToken, item: CardItem, asked: Extract<AskedGear, { do: 'spend' }>, left: number): PlayRefusal | null {
    const { play, hero } = token;
    let state = this.stateOf(token);
    const marks: Record<string, number> = {};
    for (const [index, use] of (this.wayOf(item, asked) ?? []).entries()) {
      const amount = this.amountOf(token, use, asked, state);
      const settled = settleUse(play, use, state, amount);
      const mine: Record<string, number> = 'refused' in settled ? {} : settled.marks;
      const made = this.make(player, token, use, { asked: { kind: 'use', use: use.id }, state, amount, bonuses: [], marks: mine, item: true });
      // Nothing was rolled nor paid yet: it goes back.
      if (typeof made === 'object' && index === 0) return made;
      Object.assign(marks, mine);
      state = { ...state, marks: { ...state.marks, ...mine } };
    }
    this.keep(token, marks);
    if (item.boons?.length) {
      const boons = item.boons.map((boon): CardBoon => ({ ...boon, id: `boon-${this.boonsMade += 1}`, name: item.name }));
      this.boons.set(hero, [...(this.boons.get(hero) ?? []), ...boons].slice(-MOST_BOONS));
    }
    const does = [...(item.boons ?? []).map(boonText)].join(', ') || item.says || '';
    this.say(player, `${player.name}: used up ${item.name}${left > 0 ? ` (${left} left)` : ''}${does ? `. ${does}` : ''}`, token);
    return null;
  }

  /** The bonuses for a while that went into a roll are over, where they were for one. */
  private takeBoons({ hero, play }: PlayedToken, to: TraitName | 'spellcast' | 'damage' | undefined): void {
    const what = to === 'spellcast' ? play.casts : to;
    const boons = this.boons.get(hero);
    if (what && boons) this.boons.set(hero, boons.filter((boon) => boon.until !== 'roll' || boon.to !== what));
  }

  /** Whether the hero has a bonus for a while on rolls with `trait`. */
  hasBoon(token: PlayedToken, trait: TraitName | undefined): boolean {
    return boonsFor(token.play, this.stateOf(token), trait).length > 0;
  }

  /** Rolls `formula` for the player with what the sheet adds to it, paid for once it was rolled; `trait`: the one it is with. */
  roll(player: SessionPlayer, token: PlayedToken, formula: string, extras: PlayerRollExtras, added: RollWith, trait?: TraitName): PlayRefusal | null {
    const settled = settleBonuses(token.play, added.bonuses, added.boost === true, this.stateOf(token));
    if ('refused' in settled) return settled.refused;
    if (!this.canKeep(token, settled.marks)) return { reason: 'not-held' };
    const from: RollFrom = { tokenId: token.tokenId, ...extras.from, ...(settled.bonuses.some((bonus) => bonus.experience) ? { experience: true } : {}) };
    const bonuses = [...settled.bonuses, ...boonsFor(token.play, this.stateOf(token), trait)];
    if (this.rolls(player, withBonuses(formula, bonuses), { ...extras, from }) === null) return { reason: 'busy' };
    this.takeBoons(token, trait);
    return this.keep(token, settled.marks);
  }

  private keepNumber(player: SessionPlayer, token: PlayedToken, id: string, value: number): PlayRefusal | null {
    const keep = token.play.keeps?.find((candidate) => candidate.id === id);
    if (!keep || !fitsKeep(keep, value)) return { reason: 'no' };
    const before = keptNumber(token.play, this.stateOf(token), id);
    this.numbers.set(token.hero, id, value);
    // What a hero changes at a rest or a new level the GM hears of; a token more or less on a card they do not.
    if (before !== value && (keep.as === 'number' || keep.as === 'die')) this.say(player, `${player.name}: ${keep.name}, ${keep.label} ${keep.as === 'die' ? 'd' : ''}${value}`, token);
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
    // What a player says they pay is never more than the text and their hero allow: its dice follow it.
    const amount = Math.max(1, Math.min(asked.amount ?? 1, mostOf(play, use, state) ?? 1));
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
    if (made === 'untold') this.tell(player, token, use, amount);
    return null;
  }

  /** Does what a use does besides its price: `rolled` where a roll shows it, `untold` where nothing does, else why it could not. */
  private make(player: SessionPlayer, token: PlayedToken, use: CardUse, using: Using): 'rolled' | 'untold' | PlayRefusal {
    const { bonuses, state } = using;
    // In a Blaze of Glory everything critically succeeds, whatever the page says of the roll before.
    const critical = using.asked.critical === true || (blazes(state) && use.damage !== undefined && !use.damage.other && !use.chain);
    const asked: Using['asked'] = critical ? { ...using.asked, critical } : using.asked;
    const reaction = use.roll?.reaction === true || asked.reaction === true;
    const from: RollFrom = {
      tokenId: token.tokenId, ...(using.item ? {} : { use: use.id }), ...(bonuses.some((bonus) => bonus.experience) ? { experience: true } : {}),
      ...(use.roll && reaction ? { reaction: true } : {}), ...(asked.critical ? { critical: true } : {}),
    };
    if (use.roll) {
      const extras: PlayerRollExtras = { abilityName: use.name, from, ...(asked.side ? { advantage: asked.side } : {}), ...(reaction ? { reaction: true } : {}) };
      if (this.rolls(player, withBonuses(signed(use.roll.bonus), [...bonuses, ...boonsFor(token.play, using.state, use.roll.trait)]), extras) === null) return { reason: 'busy' };
      this.takeBoons(token, use.roll.trait);
      return 'rolled';
    }
    if (use.gain.some((gain) => gain.dice)) return this.rollGains(player, token, use, using, { abilityName: use.name, plain: true, from });
    const { rolls } = this.options;
    if (use.damage) return this.rollDamage(player, token, use, { ...using, asked }, { abilityName: use.damage.other ? use.name : `${use.name} damage`, plain: true, from });
    if (use.again) {
      const done = rolls?.rollAgain(player, { ...use.again, ...(asked.roll ? { roll: asked.roll } : {}), ...(asked.dice ? { dice: asked.dice } : {}) }, { abilityName: use.name, from }) ?? 'none';
      return done === 'done' ? 'rolled' : { reason: done === 'busy' ? 'busy' : 'no-roll' };
    }
    if (use.calms && !rolls?.calm(player)) return { reason: 'no-roll' };
    if (use.next) {
      const check = rolls?.lastCheck(player) ?? null;
      if (use.next.fear && !check) return { reason: 'no-roll' };
      const damage: PaidDamage = { ...(use.next.fear ? { fear: check!.fear } : {}), ...(use.next.die ? { die: use.next.die, ...(use.weapon ? { weapon: use.weapon } : {}) } : {}) };
      this.paid.set(token.hero, [...(this.paid.get(token.hero) ?? []).slice(-7), { by: player, damage, checks: [check?.root ?? null], most: use.next.fear ? 1 : 2 }]);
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

  private rollDamage(player: SessionPlayer, token: PlayedToken, use: CardUse, { asked, state, amount, marks, item }: Using, extras: PlayerRollExtras): 'rolled' | 'untold' | PlayRefusal {
    const { rolls } = this.options;
    const dice = rolledDice(token.play, use, state, { amount, critical: asked.critical === true });
    if (!dice) return 'untold';
    if (use.chain) return (rolls?.rollChain(player, dice.sides, extras) ?? null) === null ? { reason: 'busy' } : 'rolled';
    const rolled = rolls ? rolls.rollDice(player, dice, extras) : this.rolls(player, diceFormulaOf(dice), extras) === null ? null : { shown: [] };
    if (!rolled) return { reason: 'busy' };
    if (dealsDamage(use) && state.next) this.paid.set(token.hero, (this.paid.get(token.hero) ?? []).filter(({ damage }) => damage.die !== undefined && damage.weapon !== use.weapon));
    if (dealsDamage(use) && use.weapon !== undefined) this.takeBoons(token, 'damage');
    if (item && use.results) {
      const total = rolled.shown.reduce((sum, { value }) => sum + value, 0);
      const brought = use.results.find(({ least, most }) => total >= least && total <= most);
      const [only, ...others] = brought?.options ?? [];
      const settled = only && others.length === 0 && only.cost.length === 0 ? settle(token.play, { ...state, marks: { ...state.marks, ...marks } }, [], only.gain) : null;
      if (settled && !('refused' in settled)) Object.assign(marks, settled.marks);
    }
    const { tells } = dice.rules;
    if (tells && rolled.shown.some(({ value, max }) => value === (tells.shows === 'most' ? max : tells.shows))) this.say(player, `${player.name}: ${use.name}. ${tells.text}`, token);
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

  /** A notice for the GM, and a line in their table log (`Anna: ` is said there by the name over it); what comes faster than anyone reads is left out. */
  private say(player: SessionPlayer, text: string, token?: Pick<PlayedToken, 'tokenId' | 'mapPath'>): void {
    if (!this.saying.allow(player.playerId, this.options.now?.() ?? Date.now())) return;
    this.options.notify?.(text);
    const { name } = player;
    this.options.log?.({ name, text: text.startsWith(`${name}: `) ? text.slice(name.length + 2) : text, ...(token ? { tokenId: token.tokenId, mapPath: token.mapPath } : {}) });
  }

  /** The GM hears of what no roll shows: "Anna: Second Wind (Spend a Hope)". */
  private tell(player: SessionPlayer, token: PlayedToken, use: CardUse, amount: number): void {
    const { play } = token;
    const does = use.cost.length + use.gain.length > 0 || use.advantage ? ` (${useText(play, use, undefined, amount)})` : '';
    this.say(player, `${player.name}: ${use.name}${does}`, token);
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
