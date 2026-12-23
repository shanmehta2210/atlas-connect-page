/**
 * What a player does on Atlas's card of their token besides rolling its dice links (`sheetCards.ts`): mark a track (Hit
 * Points, Hope), add an Experience to the next roll, use an ability by the button beside it (`abilityText.ts`). The GM's
 * side finds them as it draws the card (`cardPlays.ts`) and settles every request by them on the token's own values; the
 * page draws them and says on each button what it does, by the same rules, so the two never disagree. Pure.
 */
import { PRICE_NAMES, type AbilityUse, type DiceTimes, type PriceName, type UsePeriod } from './abilityText';
import type { AdvantageSide } from './sheets';

export const PLAY_LIMITS = {
  tracks: 40,
  bonuses: 40,
  uses: 240,
  /** An id, a key or a name. */
  text: 120,
  number: 1000,
  /** Experiences one roll may add. */
  armed: 10,
} as const;

/** A row of boxes, or a gauge: a field Atlas keeps a value of on the token. */
export interface CardTrack {
  /** What the token keeps its value under (`resources`), as Atlas makes it of the field's name. */
  key: string;
  label: string;
  max: number;
  /** One that says what is left starts full (`down`), one that says what is marked starts empty (`up`). */
  counts: 'up' | 'down';
  /** What the abilities' texts call it, where they name it. */
  of?: PriceName;
  /** Players see it and may not change it, by hand or by using an ability. */
  fixed?: true;
}

/** A named bonus the player adds to their next roll. */
export interface CardBonus {
  name: string;
  value: number;
  /** An Experience, which costs a Hope each time. */
  experience?: true;
}

/** A button beside an ability. */
export interface CardUse extends Omit<AbilityUse, 'limit' | 'roll'> {
  id: string;
  /** What it is a use of: the ability's name, the weapon's. */
  name: string;
  /** Buttons with the same `id` count towards one limit. */
  limit?: { id: string; times: number; per: UsePeriod };
  roll?: { name: string; bonus: number; difficulty?: number; reaction?: true };
}

export interface CardPlay {
  tracks: CardTrack[];
  bonuses: CardBonus[];
  uses: CardUse[];
  /** A Daggerheart hero's: a check is rolled with Hope and Fear, and each Experience added to it costs a Hope. */
  duality?: true;
  /** How many dice the hero's damage has: the note's number, and the track where it is kept. */
  proficiency?: { base: number; key?: string };
  /** The bonus of the hero's spellcasting trait. */
  spellcast?: number;
  tier?: number;
}

/** What changes as the hero plays: the token's kept value of each track, and how often each limit was used. */
export interface CardState {
  marks: Record<string, number>;
  used?: Record<string, number>;
}

/** What a roll from the sheet adds to its dice: bonuses by name, their Experiences paid for the hero's own way with `boost`. */
export interface RollWith {
  bonuses: string[];
  boost?: true;
}

/** What a player does on their sheet besides rolling it (`sheet-play`). */
export type SheetPlay =
  /** Sets what tracks keep, by their keys. */
  | { kind: 'mark'; values: Record<string, number> }
  /** Uses an ability: `amount` where its text leaves that to the player; `critical` for the damage of a critical hit; `reaction` for a roll that is one. */
  | { kind: 'use'; use: string; amount?: number; side?: AdvantageSide; with?: RollWith; critical?: true; reaction?: true }
  /** Takes back a use of an ability with a limit: a rest gave it again, or it was a slip. */
  | { kind: 'again'; use: string };

export type PlayRefusal =
  /** Used as often as its limit allows. */
  | { reason: 'used' }
  /** Not enough left to pay with. */
  | { reason: 'short'; of: PriceName }
  /** The GM's Atlas is on another map just now, and only the map it is on can be written. */
  | { reason: 'not-held' }
  /** More rolls a second than the GM's side takes. */
  | { reason: 'busy' }
  /** Not there any more, or not theirs: the sheet changed under the player's finger. */
  | { reason: 'no' };

const clamp = (value: number, most: number): number => Math.max(0, Math.min(most, value));
const signed = (value: number): string => (value < 0 ? String(value) : `+${value}`);

// ── Tracks ───────────────────────────────────────────────────────────────

/** The hero has these and spends them; the others are marked and cleared. */
const HAD: ReadonlySet<PriceName | undefined> = new Set<PriceName | undefined>(['hope', 'focus', 'favor']);

/** A track's kept value: the token's own, else what it starts with. */
export const keptOf = (track: CardTrack, state: CardState | undefined): number =>
  clamp(state?.marks[track.key] ?? (track.counts === 'down' ? track.max : 0), track.max);

/** Which way paying moves the kept value: down where it is what is left, up where it is what is marked. */
const payStep = (track: CardTrack): 1 | -1 => (track.counts === 'down' || HAD.has(track.of) ? -1 : 1);

/** How many more can be paid from a track. */
export const payable = (track: CardTrack, state: CardState | undefined): number =>
  (payStep(track) < 0 ? keptOf(track, state) : track.max - keptOf(track, state));

export const trackFor = (play: CardPlay, of: PriceName): CardTrack | undefined => play.tracks.find((track) => track.of === of && !track.fixed);

/** The kept value of `track` after `amount` more is gained (Hope) or cleared (Stress); a track that is full stays so. */
export const gained = (track: CardTrack, state: CardState | undefined, amount: number): number =>
  clamp(keptOf(track, state) - payStep(track) * amount, track.max);

// ── Uses ─────────────────────────────────────────────────────────────────

/** How many of a price are paid: the player's pick where the text leaves it to them. */
const paidOf = (price: AbilityUse['cost'][number], amount: number): number =>
  (price.any ? Math.max(1, Math.min(price.amount || PLAY_LIMITS.number, amount)) : price.amount);

/** The most a player can pick for a use that leaves the amount to them; null for one that does not. */
export function mostOf(play: CardPlay, use: CardUse, state: CardState | undefined): number | null {
  const price = use.cost.find((candidate) => candidate.any);
  if (!price) return null;
  const track = trackFor(play, price.of);
  const left = track ? payable(track, state) : 12;
  return price.amount > 0 ? Math.min(price.amount, left) : left;
}

export const usedUp = (use: CardUse, state: CardState | undefined): boolean =>
  use.limit !== undefined && (state?.used?.[use.limit.id] ?? 0) >= use.limit.times;

type Settled = { marks: Record<string, number> } | { refused: PlayRefusal };

/** What paying these prices, then gaining these, makes of the tracks. A thing no track counts is left to the table. */
function settle(play: CardPlay, state: CardState | undefined, costs: ReadonlyArray<{ of: PriceName; amount: number }>, gains: ReadonlyArray<{ of: PriceName; amount: number }>): Settled {
  const marks: Record<string, number> = {};
  const now = (): CardState => ({ marks: { ...state?.marks, ...marks } });
  for (const { of, amount } of costs) {
    const track = trackFor(play, of);
    if (!track) continue;
    if (payable(track, now()) < amount) return { refused: { reason: 'short', of } };
    marks[track.key] = keptOf(track, now()) + payStep(track) * amount;
  }
  for (const { of, amount } of gains) {
    const track = trackFor(play, of);
    if (track) marks[track.key] = gained(track, now(), amount);
  }
  return { marks };
}

/**
 * What using `use` makes of the tracks, or why it cannot be used now. `amount`: how many the player pays where the text
 * leaves it to them. `rolled`: what each of its rolled gains came to; without it those are left out.
 */
export function settleUse(play: CardPlay, use: CardUse, state: CardState | undefined, amount = 1, rolled: readonly number[] = []): Settled {
  if (usedUp(use, state)) return { refused: { reason: 'used' } };
  let at = 0;
  return settle(
    play, state,
    use.cost.map((price) => ({ of: price.of, amount: paidOf(price, amount) })),
    use.gain.map((gain) => ({ of: gain.of, amount: gain.dice ? rolled[at++] ?? 0 : gain.amount })),
  );
}

/** The use that pays for an Experience in another way ("mark a Stress instead of spending a Hope"), where the hero has one. */
export const experienceUse = (play: CardPlay): CardUse | undefined => play.uses.find((use) => use.experience !== undefined);

/**
 * The bonuses a roll adds, and what they cost: a Hope for each Experience of a Daggerheart hero, or with `boost` what
 * the hero's own ability asks in its place, which then counts it more than once.
 */
export function settleBonuses(play: CardPlay, names: readonly string[], boost: boolean, state: CardState | undefined): (Extract<Settled, { marks: unknown }> & { bonuses: CardBonus[] }) | { refused: PlayRefusal } {
  const armed = [...new Set(names)].map((name) => play.bonuses.find((bonus) => bonus.name === name)).filter((bonus): bonus is CardBonus => bonus !== undefined);
  const other = boost ? experienceUse(play) : undefined;
  const price = other ? other.cost.map(({ of, amount }) => ({ of, amount })) : [{ of: 'hope' as const, amount: 1 }];
  const settled = settle(play, state, armed.filter((bonus) => bonus.experience).flatMap(() => price), []);
  if ('refused' in settled) return settled;
  return { ...settled, bonuses: armed.map((bonus) => ({ ...bonus, value: bonus.value * (bonus.experience ? other?.experience ?? 1 : 1) })) };
}

// ── Dice ─────────────────────────────────────────────────────────────────

/** A roll that takes a side and Experiences: a bare bonus (the game's own dice are added to it), or one with those dice. */
export const isCheck = (formula: string): boolean => /^[+-]\d+$/.test(formula) || /^2d12(?!\d)/i.test(formula) || /(^|[^\d])1?d20(?!\d)/i.test(formula);

/** A bonus's name as Atlas's dice take one, in brackets after its number: words, 24 characters at most. */
const diceLabel = (name: string): string => name.replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N} '-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 24).trim();

/** `formula` with each bonus after it, named: `+2+2[Old soldier]`. */
export const withBonuses = (formula: string, bonuses: readonly CardBonus[]): string =>
  formula + bonuses.map(({ name, value }) => `${signed(value)}${diceLabel(name) ? `[${diceLabel(name)}]` : ''}`).join('');

/** The hero's Proficiency: what the token's track holds once it was marked, else the note's number. */
export function proficiencyOf(play: CardPlay, state: CardState | undefined): number {
  const { base = 1, key } = play.proficiency ?? {};
  const kept = key === undefined ? 0 : state?.marks[key] ?? 0;
  return Math.max(1, kept || base);
}

function timesOf(play: CardPlay, times: DiceTimes | undefined, state: CardState | undefined, amount: number): number {
  switch (times) {
    case 'proficiency': return proficiencyOf(play, state);
    case 'spellcast': return play.spellcast ?? 0;
    case 'tier': return play.tier ?? 1;
    case 'spent': return amount;
    default: return 1;
  }
}

/** The dice of a use as they are rolled now ("2d10+2" with a Proficiency of 2); null for none. A critical adds the most they can show. */
export function diceOf(play: CardPlay, use: CardUse, state: CardState | undefined, { amount = 1, critical = false }: { amount?: number; critical?: boolean } = {}): string | null {
  const match = /^(\d*)d(\d+)(?:([+-]\d+))?$/i.exec(use.damage?.dice ?? '');
  if (!match) return null;
  const count = Number(match[1] || 1) * timesOf(play, use.damage?.times, state, amount);
  if (count < 1) return null;
  return `${count}d${match[2]!}${match[3] ?? ''}${critical && !use.damage?.other ? `+${count * Number(match[2])}[Critical]` : ''}`;
}

// ── What a button says ───────────────────────────────────────────────────

const WORDS: Readonly<Record<PriceName, readonly [one: string, many: string]>> = {
  hope: ['Hope', 'Hope'], stress: ['Stress', 'Stress'], armor: ['Armor Slot', 'Armor Slots'], hp: ['Hit Point', 'Hit Points'], focus: ['Focus', 'Focus'], favor: ['Favor', 'Favor'],
};
const amountText = (of: PriceName, amount: number | string): string => {
  const [one, many] = WORDS[of];
  return amount === 1 ? `${/^[aeiou]/i.test(one) ? 'an' : 'a'} ${one}` : `${amount} ${many}`;
};
const payText = (of: PriceName, amount: number): string => `${HAD.has(of) ? 'spend' : 'mark'} ${amountText(of, amount)}`;
const gainText = (of: PriceName, amount: number | string): string => `${HAD.has(of) ? 'gain' : 'clear'} ${amountText(of, amount)}`;
const listed = (parts: readonly string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)!}`);
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const OFTEN: Readonly<Record<number, string>> = { 1: 'once', 2: 'twice' };
export const limitText = ({ times, per }: { times: number; per: UsePeriod }): string => `${OFTEN[times] ?? `${times} times`} per ${per.replace('-', ' ')}`;

/** What a use does, for its button: "Spend 3 Hope", "Spellcast +2 vs 13", "2d10+2 magic damage". */
export function useText(play: CardPlay, use: CardUse, state: CardState | undefined, amount = 1): string {
  const parts: string[] = [];
  const paid = listed(use.cost.map((price) => payText(price.of, paidOf(price, amount))));
  const back = listed(use.gain.map((gain) => gainText(gain.of, gain.dice ?? gain.amount)));
  if (paid || back) parts.push([paid, back].filter(Boolean).join(', '));
  if (use.experience !== undefined) parts.push(`next Experience ×${use.experience}`);
  if (use.advantage) parts.push('advantage');
  if (use.roll) parts.push(`${use.roll.reaction ? 'Reaction: ' : ''}${use.roll.name} ${signed(use.roll.bonus)}${use.roll.difficulty ? ` vs ${use.roll.difficulty}` : ''}`);
  const dice = diceOf(play, use, state, { amount });
  if (dice) parts.push(use.damage?.other ? `roll ${dice}` : `${dice} ${use.damage?.type ? `${use.damage.type} ` : ''}damage`);
  return parts.length > 0 ? capital(parts.join(' · ')) : 'Use';
}

/** What a roll with these bonuses adds and costs: "+2 Old soldier, +2 Sailor · spend 2 Hope"; empty for none. */
export function bonusesText(play: CardPlay, names: readonly string[], boost: boolean): string {
  const armed = play.bonuses.filter((bonus) => names.includes(bonus.name));
  const experiences = armed.filter((bonus) => bonus.experience).length;
  const other = boost ? experienceUse(play) : undefined;
  const price = other ? other.cost : [{ of: 'hope' as const, amount: 1 }];
  const paid = experiences > 0 ? listed(price.filter(({ of }) => trackFor(play, of)).map(({ of, amount }) => payText(of, amount * experiences))) : '';
  const added = armed.map((bonus) => `${signed(bonus.value * (bonus.experience ? other?.experience ?? 1 : 1))} ${bonus.name}`).join(', ');
  return [added, paid].filter(Boolean).join(' · ');
}

/** Why a use was refused, for the player. */
export function refusalText(refusal: PlayRefusal): string {
  switch (refusal.reason) {
    case 'used': return 'That was already used.';
    case 'short': return HAD.has(refusal.of) ? `Not enough ${WORDS[refusal.of][1]}.` : `No ${WORDS[refusal.of][1]} left to mark.`;
    case 'not-held': return 'The GM is on another map just now.';
    case 'busy': return 'That was too fast, please try again.';
    default: return 'That did not work.';
  }
}

// ── Checks ───────────────────────────────────────────────────────────────

type Rec = Record<string, unknown>;
const isObject = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);
const isName = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= PLAY_LIMITS.text;
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= PLAY_LIMITS.number;
const isFlag = (value: unknown): boolean => value === undefined || value === true;
const isPrice = (value: unknown): value is PriceName => (PRICE_NAMES as readonly unknown[]).includes(value);
const PERIODS: ReadonlySet<unknown> = new Set<UsePeriod>(['rest', 'long-rest', 'session', 'scene']);
const TIMES: ReadonlySet<unknown> = new Set<DiceTimes | undefined>(['proficiency', 'spellcast', 'tier', 'spent', undefined]);
const DICE = /^\d{1,3}d\d{1,4}(?:[+-]\d{1,4})?$/;

const isTrack = (value: unknown): boolean => isObject(value) && isName(value.key) && typeof value.label === 'string' && value.label.length <= PLAY_LIMITS.text
  && isCount(value.max) && value.max >= 0 && (value.counts === 'up' || value.counts === 'down') && isFlag(value.fixed)
  && (value.of === undefined || isPrice(value.of));

function isUse(value: unknown): boolean {
  if (!isObject(value) || !isName(value.id) || !isName(value.name) || !Array.isArray(value.cost) || !Array.isArray(value.gain)) return false;
  const { limit, roll, damage } = value;
  return value.cost.length <= PRICE_NAMES.length && value.cost.every((price) => isObject(price) && isPrice(price.of) && isCount(price.amount) && price.amount >= 0 && isFlag(price.any))
    && value.gain.length <= PRICE_NAMES.length && value.gain.every((gain) => isObject(gain) && isPrice(gain.of) && isCount(gain.amount) && gain.amount >= 0
      && (gain.dice === undefined || (typeof gain.dice === 'string' && DICE.test(gain.dice))))
    && (limit === undefined || (isObject(limit) && isName(limit.id) && isCount(limit.times) && limit.times > 0 && PERIODS.has(limit.per)))
    && (roll === undefined || (isObject(roll) && isName(roll.name) && isCount(roll.bonus) && (roll.difficulty === undefined || isCount(roll.difficulty)) && isFlag(roll.reaction)))
    && (damage === undefined || (isObject(damage) && typeof damage.dice === 'string' && DICE.test(damage.dice) && TIMES.has(damage.times) && isFlag(damage.other)
      && (damage.type === undefined || damage.type === 'physical' || damage.type === 'magic')))
    && isFlag(value.advantage) && (value.experience === undefined || isCount(value.experience));
}

export function isCardPlay(value: unknown): value is CardPlay {
  return isObject(value)
    && Array.isArray(value.tracks) && value.tracks.length <= PLAY_LIMITS.tracks && value.tracks.every(isTrack)
    && Array.isArray(value.bonuses) && value.bonuses.length <= PLAY_LIMITS.bonuses && value.bonuses.every((bonus) => isObject(bonus) && isName(bonus.name) && isCount(bonus.value) && isFlag(bonus.experience))
    && Array.isArray(value.uses) && value.uses.length <= PLAY_LIMITS.uses && value.uses.every(isUse)
    && isFlag(value.duality)
    && (value.proficiency === undefined || (isObject(value.proficiency) && isCount(value.proficiency.base) && (value.proficiency.key === undefined || isName(value.proficiency.key))))
    && (value.spellcast === undefined || isCount(value.spellcast)) && (value.tier === undefined || isCount(value.tier));
}

const isCounts = (value: unknown, most: number): boolean => isObject(value) && Object.keys(value).length <= most
  && Object.entries(value).every(([key, count]) => isName(key) && isCount(count) && count >= 0);

export const isRollWith = (value: unknown): value is RollWith => isObject(value) && Array.isArray(value.bonuses)
  && value.bonuses.length <= PLAY_LIMITS.armed && value.bonuses.every(isName) && isFlag(value.boost);

export function isSheetPlay(value: unknown): value is SheetPlay {
  if (!isObject(value)) return false;
  switch (value.kind) {
    case 'mark': return isCounts(value.values, PLAY_LIMITS.tracks);
    case 'use': return isName(value.use) && (value.amount === undefined || (isCount(value.amount) && value.amount > 0))
      && (value.side === undefined || value.side === 'advantage' || value.side === 'disadvantage')
      && (value.with === undefined || isRollWith(value.with)) && isFlag(value.critical) && isFlag(value.reaction);
    case 'again': return isName(value.use);
    default: return false;
  }
}

export function isPlayRefusal(value: unknown): value is PlayRefusal {
  return isObject(value) && (value.reason === 'short' ? isPrice(value.of) : value.reason === 'used' || value.reason === 'not-held' || value.reason === 'busy' || value.reason === 'no');
}

export function isCardState(value: unknown): value is CardState {
  return isObject(value) && isCounts(value.marks, PLAY_LIMITS.tracks) && (value.used === undefined || isCounts(value.used, PLAY_LIMITS.uses));
}
