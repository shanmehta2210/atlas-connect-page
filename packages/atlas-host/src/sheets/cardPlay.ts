/**
 * What a player does on Atlas's card of their token besides rolling its dice links (`sheetCards.ts`): mark a track (Hit
 * Points, Hope), add an Experience to the next roll, use an ability by the button beside it (`abilityText.ts`). The GM's
 * side finds them as it draws the card (`cardPlays.ts`) and settles every request by them on the token's own values; the
 * page draws them and says on each button what it does, by the same rules, so the two never disagree. Pure.
 */
import { PRICE_NAMES, TRAIT_NAMES, type AbilityGain, type AbilityPrice, type AbilityUse, type DiceTimes, type PriceName, type TraitName, type UsePeriod } from './abilityText';
import { DIE_SIZES, type AbilityKeep, type DamageRules, type DiceAgain } from './diceText';
import type { Boon } from './itemText';
import { isCardRest, isRestPlay, type CardRest, type RestPlay } from './restMoves';
import { isCardDeath, isDeathPlay, type CardDeath, type DeathPlay } from './deathMoves';
import type { AdvantageSide } from './sheets';

export const PLAY_LIMITS = {
  tracks: 40,
  bonuses: 40,
  uses: 240,
  keeps: 60,
  /** What one die's numbers may bring, and the ways of one of them. */
  results: 12,
  /** Dice of one roll a player may pick to roll again. */
  dice: 100,
  /** An id, a key or a name. */
  text: 120,
  number: 1000,
  /** Experiences one roll may add. */
  armed: 10,
  /** Things a hero owns, what each may do, and the bonuses that hold for a while. */
  items: 120,
  ways: 6,
  boons: 24,
  /** A thing's numbers in a line, and its own words. */
  about: 200,
  says: 600,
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
export interface CardUse extends Omit<AbilityUse, 'limit' | 'roll' | 'damage'> {
  id: string;
  /** What it is a use of: the ability's name, the weapon's. */
  name: string;
  /** Buttons with the same `id` count towards one limit. */
  limit?: { id: string; times: number; per: UsePeriod };
  roll?: { name: string; bonus: number; trait?: TraitName | 'spellcast'; difficulty?: number; reaction?: true; attack?: true };
  damage?: NonNullable<AbilityUse['damage']> & { rules?: DamageRules };
  /** The weapon it is of, by name: its attack, its damage, what its features do. */
  weapon?: string;
  melee?: true;
  /** The number the hero keeps for it (`CardKeep.id`). */
  keep?: string;
}

/** A number the hero keeps beside an ability, over sessions and maps. */
export interface CardKeep extends AbilityKeep {
  id: string;
  /** The ability's name. */
  name: string;
}

/** A bonus the hero has for a while, with the thing it came from. */
export interface CardBoon extends Boon {
  id: string;
  name: string;
}

/** A thing the hero owns, as their note has it (`heroGear.ts`). */
export interface CardItem {
  id: string;
  name: string;
  kind: 'weapon' | 'armor' | 'item';
  /** On, or in hand: its numbers count. */
  worn?: true;
  /** What a weapon takes, where that is known. */
  hand?: 'primary' | 'secondary' | 'both';
  /** How many there are, from two on. */
  count?: number;
  /** Its numbers in a line: "Knowledge / Far \u00b7 d6+3 mag". */
  about?: string;
  /** Its own words: a feature, or what using it up does. */
  says?: string;
  /** One that is used up: what that does, each way a choice, with all of its uses done together. None: its words say it all. */
  ways?: CardUse[][];
  /** The bonuses it leaves behind. */
  boons?: Boon[];
}

export interface CardPlay {
  tracks: CardTrack[];
  bonuses: CardBonus[];
  uses: CardUse[];
  keeps?: CardKeep[];
  /** A Daggerheart hero's: a check is rolled with Hope and Fear, and each Experience added to it costs a Hope. */
  duality?: true;
  /** How many dice the hero's damage has: the note's number, and the track where it is kept. */
  proficiency?: { base: number; key?: string };
  /** The bonus of the hero's spellcasting trait. */
  spellcast?: number;
  /** The trait that is. */
  casts?: TraitName;
  tier?: number;
  level?: number;
  /** What the hero owns, where it can be put on, away or used up. */
  gear?: CardItem[];
  /** The hero can ask for a rest from the sheet (`cardRest.ts`). */
  rests?: true;
  /** The hero makes a death move from the sheet as their last Hit Point is marked (`cardDeath.ts`). */
  deaths?: true;
}

/** What changes as the hero plays: the token's kept value of each track, and how often each limit was used. */
export interface CardState {
  marks: Record<string, number>;
  used?: Record<string, number>;
  /** The numbers the hero keeps, by their ids, where one was set. */
  kept?: Record<string, number>;
  next?: PaidDamage;
  /** Bonuses from things used up. */
  boons?: CardBoon[];
  /** The rest the hero asked for, or is taking. */
  rest?: CardRest;
  /** Every Hit Point is marked: the death move they made, or none yet. */
  death?: CardDeath;
}

/** What was paid for and waits for the hero's next damage roll: a Fear Die's result added to it, dice of another size for a weapon. */
export interface PaidDamage {
  fear?: number;
  die?: number;
  /** The weapon `die` is for. */
  weapon?: string;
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
  /**
   * Uses an ability: `amount` where its text leaves that to the player; `critical` for the damage of a critical hit;
   * `reaction` for a roll that is one. One that changes a roll names it (`roll`, its entry in the log), and the dice of
   * it the player picked, by their places in it.
   */
  | { kind: 'use'; use: string; amount?: number; side?: AdvantageSide; with?: RollWith; critical?: true; reaction?: true; roll?: string; dice?: number[] }
  /** Sets a number the hero keeps. */
  | { kind: 'keep'; keep: string; value: number }
  /** Takes back a use of an ability with a limit: a rest gave it again, or it was a slip. */
  | { kind: 'again'; use: string }
  /** Puts something on: a weapon in place of those `away`, which costs a Stress in `danger`. */
  | { kind: 'gear'; do: 'wear'; item: string; away?: string[]; danger?: true }
  | { kind: 'gear'; do: 'stow'; item: string }
  /** Uses one up, in the way picked; `amount` as for an ability. */
  | { kind: 'gear'; do: 'spend'; item: string; way?: number; amount?: number }
  /** A bonus from something used up is over. */
  | { kind: 'drop'; boon: string }
  | RestPlay
  | DeathPlay;

export type PlayRefusal =
  /** Used as often as its limit allows. */
  | { reason: 'used' }
  /** Not enough left to pay with. */
  | { reason: 'short'; of: PriceName }
  /** The GM's Atlas is on another map just now, and only the map it is on can be written. */
  | { reason: 'not-held' }
  /** More rolls a second than the GM's side takes. */
  | { reason: 'busy' }
  /** It changes a roll, and there is none it could: none was made, or another one since. */
  | { reason: 'no-roll' }
  /** Not there any more, or not theirs: the sheet changed under the player's finger. */
  | { reason: 'no' };

/** What a player's own roll was for, told only to them (`DiceLogEntry.from`): what it may bring is read off their sheet by it. */
export interface RollFrom {
  tokenId: string;
  /** The use it was rolled by; without it a check or a dice link of the sheet. */
  use?: string;
  /** An Experience was added to it. */
  experience?: true;
  reaction?: true;
  /** The damage of a critical hit. */
  critical?: true;
  /** The entry it takes the place of: dice of that roll were rolled again. */
  again?: string;
}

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

// ── Numbers the hero keeps ───────────────────────────────────────────────

/** A number the hero keeps, or null while they have not chosen it. */
export function keptNumber(play: CardPlay, state: CardState | undefined, id: string | undefined): number | null {
  const keep = play.keeps?.find((candidate) => candidate.id === id);
  if (!keep) return null;
  const kept = state?.kept?.[keep.id];
  return kept !== undefined && fitsKeep(keep, kept) ? kept : keep.start ?? null;
}

/** The numbers a kept one may be, where they are few enough to be picked from. */
export const choicesOfKeep = (keep: AbilityKeep): number[] =>
  (keep.as === 'die' ? DIE_SIZES.filter((size) => size >= keep.least && size <= keep.most) : Array.from({ length: keep.most - keep.least + 1 }, (_, index) => keep.least + index));

export const fitsKeep = (keep: AbilityKeep, value: number): boolean =>
  Number.isInteger(value) && value >= keep.least && value <= keep.most && (keep.as !== 'die' || (DIE_SIZES as readonly number[]).includes(value));

// ── Uses ─────────────────────────────────────────────────────────────────

/** How many of a price are paid: the player's pick where the text leaves it to them. */
const paidOf = (price: AbilityUse['cost'][number], amount: number): number =>
  (price.any ? Math.max(1, Math.min(price.amount || PLAY_LIMITS.number, amount)) : price.amount);

/** How many were paid where the player picks: what a gain of \u201cthat many\u201d is.  */
const sameOf = (use: CardUse, amount: number): number => use.cost.filter((price) => price.any).reduce((sum, price) => sum + paidOf(price, amount), 0);

/** The most a player can pick for a use that leaves the amount to them; null for one that does not. */
export function mostOf(play: CardPlay, use: CardUse, state: CardState | undefined): number | null {
  const price = use.cost.find((candidate) => candidate.any);
  if (!price) return null;
  const track = trackFor(play, price.of);
  let left = track ? payable(track, state) : 12;
  // What clears that many of something is not paid for more than there is to clear.
  const [same] = use.gain;
  const gains = same?.same && use.gain.length === 1 && !use.roll && !use.damage ? trackFor(play, same.of) : undefined;
  if (gains) left = Math.min(left, Math.abs(gained(gains, state, gains.max) - keptOf(gains, state)));
  return price.amount > 0 ? Math.min(price.amount, left) : left;
}

export const usedUp = (use: CardUse, state: CardState | undefined): boolean =>
  use.limit !== undefined && (state?.used?.[use.limit.id] ?? 0) >= use.limit.times;

type Settled = { marks: Record<string, number> } | { refused: PlayRefusal };

/** What paying these prices, then gaining these, makes of the tracks. A thing no track counts is left to the table. */
export function settle(play: CardPlay, state: CardState | undefined, costs: ReadonlyArray<{ of: PriceName; amount: number }>, gains: ReadonlyArray<{ of: PriceName; amount: number }>): Settled {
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
    use.gain.map((gain) => ({ of: gain.of, amount: gain.dice ? rolled[at++] ?? 0 : gain.all ? PLAY_LIMITS.number : gain.same ? sameOf(use, amount) : gain.amount })),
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

/** So many dice of one size. */
export interface DicePool {
  count: number;
  sides: number;
}

/** The dice of a use as they are rolled now, what is added to them, and how they behave. */
export interface RolledDice extends DicePool {
  /** Those of other sizes beside them: the d6 of a weapon of d8+d6. */
  more?: DicePool[];
  /** Each with what it is for, where that has a name. */
  added: Array<{ value: number; name?: string }>;
  rules: DamageRules;
}

/** Whether a use rolls damage of its own: a weapon's, a spell's. A die added to such a roll afterwards is none, nor a Combo Die. */
export const dealsDamage = (use: CardUse): boolean => use.damage !== undefined && !use.damage.other && !use.chain && use.when?.after !== 'damage';

/** What was paid for before that this damage gets. */
function paidFor(use: CardUse, next: PaidDamage | undefined): PaidDamage {
  if (!next || !dealsDamage(use)) return {};
  return { ...(next.fear ? { fear: next.fear } : {}), ...(next.die && use.weapon !== undefined && use.weapon === next.weapon ? { die: next.die } : {}) };
}

/** The dice of a use now (two d10 with a Proficiency of 2); null for none. A critical hit adds the most they can show. */
export function rolledDice(play: CardPlay, use: CardUse, state: CardState | undefined, { amount = 1, critical = false }: { amount?: number; critical?: boolean } = {}): RolledDice | null {
  const match = /^((?:\+?\d*d\d+)+)([+-]\d+)?$/i.exec(use.damage?.dice ?? '');
  if (!match) return null;
  // Each size of a weapon's dice grows with the hero's Proficiency.
  const times = timesOf(play, use.damage?.times, state, amount);
  const [first, ...more] = match[1]!.split('+').map((pool): DicePool => {
    const [count, sides] = pool.toLowerCase().split('d');
    return { count: Number(count || 1) * times, sides: Number(sides) };
  });
  if (!first || first.count < 1) return null;
  const { fear, die } = paidFor(use, state?.next);
  first.sides = (use.chain ? keptNumber(play, state, use.keep) : die) ?? first.sides;
  // A die something used up adds to a weapon's next damage is one of its dice.
  if (dealsDamage(use) && use.weapon !== undefined) {
    for (const { die: extra, to } of state?.boons ?? []) {
      const pool = to === 'damage' ? /^(\d+)d(\d+)$/.exec(extra ?? '') : null;
      if (pool) more.push({ count: Number(pool[1]), sides: Number(pool[2]) });
    }
  }
  const added: RolledDice['added'] = [];
  if (match[2]) added.push({ value: Number(match[2]) });
  if (critical && !use.damage?.other && !use.chain) added.push({ value: [first, ...more].reduce((sum, { count, sides }) => sum + count * sides, 0), name: 'Critical' });
  if (fear) added.push({ value: fear, name: 'Fear Die' });
  return { ...first, ...(more.length > 0 ? { more } : {}), added, rules: dealsDamage(use) ? damageRulesOf(play, use, state) : {} };
}

/** All the dice of a roll, by size. */
export const poolsOf = ({ count, sides, more = [] }: DicePool & Pick<RolledDice, 'more'>): DicePool[] => [{ count, sides }, ...more];

/** A weapon's own rules for its dice, and those of the abilities the hero has switched on. */
export function damageRulesOf(play: CardPlay, use: CardUse, state: CardState | undefined): DamageRules {
  const on = (play.keeps ?? []).filter((keep) => keep.as === 'switch' && keep.rules && keptNumber(play, state, keep.id) === 1).map((keep) => keep.rules!);
  return [use.damage?.rules, ...on].filter((rules) => rules !== undefined).reduce<DamageRules>((all, rules) => ({
    ...rules, ...all,
    ...(all.more === 'again' || rules.more === 'again' ? { more: 'again' as const } : {}),
    ...(all.extra || rules.extra ? { extra: (all.extra ?? 0) + (rules.extra ?? 0) } : {}),
  }), {});
}

/** Dice as Atlas writes them: "2d10+2+20[Critical]". */
export const diceFormulaOf = ({ added, ...dice }: Omit<RolledDice, 'rules'>): string =>
  `${poolsOf(dice).map(({ count, sides }) => `${count}d${sides}`).join('+')}${added.map(({ value, name }) => `${signed(value)}${name ? `[${name}]` : ''}`).join('')}`;

/** The dice of a use as they are rolled now ("2d10+2" with a Proficiency of 2); null for none. */
export function diceOf(play: CardPlay, use: CardUse, state: CardState | undefined, asked: { amount?: number; critical?: boolean } = {}): string | null {
  const dice = rolledDice(play, use, state, asked);
  return dice && diceFormulaOf(dice);
}

// ── What a button says ───────────────────────────────────────────────────

const WORDS: Readonly<Record<PriceName, readonly [one: string, many: string]>> = {
  hope: ['Hope', 'Hope'], stress: ['Stress', 'Stress'], armor: ['Armor Slot', 'Armor Slots'], hp: ['Hit Point', 'Hit Points'], focus: ['Focus', 'Focus'], favor: ['Favor', 'Favor'],
};
const amountText = (of: PriceName, amount: number | string): string => {
  const [one, many] = WORDS[of];
  return amount === 1 ? `${/^[aeiou]/i.test(one) ? 'an' : 'a'} ${one}` : `${amount} ${many}`;
};
const gainWords = (gain: AbilityGain, paid: number): string => (gain.all ? `${HAD.has(gain.of) ? 'gain' : 'clear'} all ${WORDS[gain.of][1]}` : gainText(gain.of, gain.dice ?? (gain.same ? paid : gain.amount)));
const payText = (of: PriceName, amount: number): string => `${HAD.has(of) ? 'spend' : 'mark'} ${amountText(of, amount)}`;
const gainText = (of: PriceName, amount: number | string): string => `${HAD.has(of) ? 'gain' : 'clear'} ${amountText(of, amount)}`;
const listed = (parts: readonly string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)!}`);
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const AGAIN_TEXT: Readonly<Record<DiceAgain['of'], string>> = {
  hope: 'reroll the Hope Die', fear: 'reroll the Fear Die', either: 'reroll Hope or Fear', duality: 'reroll the Duality Dice', all: 'reroll', damage: 'reroll damage dice', swap: 'swap Hope and Fear',
};

/** What a use with this price, and this gain, asks and gives: "Mark a Stress", "Gain a Hope, clear a Stress". */
export const priceText = ({ cost, gain }: { cost: readonly AbilityPrice[]; gain: readonly AbilityGain[] }, times = 1): string =>
  capital([listed(cost.map((price) => payText(price.of, price.amount * times))), listed(gain.map((one) => gainText(one.of, one.dice ?? one.amount * times)))].filter(Boolean).join(', '));

/** Which roll a button is for, in a few words: "on a 7", "on a critical", "after a hit"; empty for any time. */
/** How the dice of a use behave, in a few words for the player who is to roll them: "a 1 counts as 8". Empty for dice like any. */
export function rulesText(play: CardPlay, use: CardUse, state: CardState | undefined): string {
  if (!dealsDamage(use)) return '';
  const { more, ones, extra, again, pairs } = damageRulesOf(play, use, state);
  const most = (dice: number): string => (dice === 1 ? 'one die' : `${dice} dice`);
  return [
    extra ? `${most(extra)} more, ${extra === 1 ? 'the lowest' : `the lowest ${extra}`} out` : '',
    again ? `${again === 1 ? '1s' : `1 to ${again}`} rolled again` : '',
    more ? 'the highest face brings another die' : '',
    ones === undefined ? '' : ones === 'most' ? 'a 1 counts as the highest face' : `a 1 counts as ${ones}`,
    pairs ? 'pairs count double' : '',
  ].filter(Boolean).join(' \u00b7 ');
}

export function whenText(play: CardPlay, use: CardUse, state: CardState | undefined): string {
  const { when } = use;
  if (!when) return '';
  if (when.shows !== undefined) {
    const shows = when.shows === 'kept' ? keptNumber(play, state, use.keep) : when.shows;
    const die = when.die === 'hope' ? ' on the Hope Die' : when.die === 'fear' ? ' on the Fear Die' : '';
    return shows === null ? 'on your number' : `on ${/^(?:8|11|18)$/.test(String(shows)) ? 'an' : 'a'} ${shows}${die}`;
  }
  const failed = when.only === 'failure';
  if (when.came) return `${when.came === 'critical' ? 'on a critical' : `with ${capital(when.came)}`}${failed ? ', if it failed' : ''}`;
  if (when.after === 'damage') return 'after a damage roll';
  if (when.after === 'attack') return when.only === 'success' ? 'after a hit' : failed ? 'after a miss' : 'after an attack';
  if (when.after === 'experience') return failed ? 'after a failed roll with an Experience' : 'with an Experience';
  return failed ? 'after a failed roll' : when.trait ? `after ${/^[aeiou]/.test(when.trait) ? 'an' : 'a'} ${capital(when.trait)} roll` : 'after a roll';
}

const OFTEN: Readonly<Record<number, string>> = { 1: 'once', 2: 'twice' };
export const limitText = ({ times, per }: { times: number; per: UsePeriod }): string => `${OFTEN[times] ?? `${times} times`} per ${per.replace('-', ' ')}`;

/** What a use does, for its button: "Spend 3 Hope", "Spellcast +2 vs 13", "2d10+2 magic damage". */
export function useText(play: CardPlay, use: CardUse, state: CardState | undefined, amount = 1): string {
  const parts: string[] = [];
  const paid = listed(use.cost.map((price) => payText(price.of, paidOf(price, amount))));
  const back = listed(use.gain.map((gain) => gainWords(gain, sameOf(use, amount))));
  if (paid || back) parts.push([paid, back].filter(Boolean).join(', '));
  if (use.experience !== undefined) parts.push(`next Experience ×${use.experience}`);
  if (use.advantage) parts.push('advantage');
  if (use.roll) parts.push(`${use.roll.reaction ? 'Reaction: ' : ''}${use.roll.name} ${signed(boonsFor(play, state, use.roll.trait).reduce((sum, { value }) => sum + value, use.roll.bonus))}${use.roll.difficulty ? ` vs ${use.roll.difficulty}` : ''}`);
  const dice = diceOf(play, use, state, { amount });
  if (use.chain && dice) parts.push(`roll ${dice.slice(1)}s until one is lower`);
  else if (dice) parts.push(use.damage?.other ? `roll ${dice}` : `${dice} ${use.damage?.type ? `${use.damage.type} ` : ''}damage`);
  if (use.again) parts.push(`${AGAIN_TEXT[use.again.of]}${use.again.advantage ? ' with advantage' : ''}`);
  if (use.next?.fear) parts.push('Fear Die to the next damage');
  if (use.next?.die) parts.push(`d${use.next.die}s for the next damage`);
  if (use.calms) parts.push('no Fear for the GM');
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

/** What a hero's bonuses for a while add to a roll with `trait`, each under the name of what gave it. */
export const boonsFor = (play: CardPlay, state: CardState | undefined, trait: TraitName | 'spellcast' | undefined): CardBonus[] => {
  const to = trait === 'spellcast' ? play.casts : trait;
  return to === undefined ? [] : (state?.boons ?? []).flatMap((boon) => (boon.to === to && boon.value ? [{ name: boon.name, value: boon.value }] : []));
};

/** A bonus for a while in a few words: "+1 Instinct, next roll". */
export const boonText = ({ to, value, die, until }: Boon): string =>
  `+${die ?? ''}${value === undefined ? '' : signed(value)}`.replace(/^\+(?=[+-])/, '') + ` ${to === 'damage' ? 'weapon damage' : capital(to)}, ${until === 'rest' ? 'until a rest' : to === 'damage' ? 'next time' : 'next roll'}`;

/** What using one of a thing up does, by the way picked. */
export const wayText = (play: CardPlay, way: readonly CardUse[], state: CardState | undefined, amount = 1): string =>
  capital(listed(way.map((use) => useText(play, use, state, amount)).map((text, index) => (index === 0 ? text : text.charAt(0).toLowerCase() + text.slice(1)))));

/** Why a use was refused, for the player. */
export function refusalText(refusal: PlayRefusal): string {
  switch (refusal.reason) {
    case 'used': return 'That was already used.';
    case 'short': return HAD.has(refusal.of) ? `Not enough ${WORDS[refusal.of][1]}.` : `No ${WORDS[refusal.of][1]} left to mark.`;
    case 'not-held': return 'The GM is on another map just now.';
    case 'busy': return 'That was too fast, please try again.';
    case 'no-roll': return 'There is no roll of yours to change just now.';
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
const DICE = /^\d{1,3}d\d{1,4}(?:\+\d{1,3}d\d{1,4}){0,3}(?:[+-]\d{1,4})?$/;
const isPositive = (value: unknown): value is number => isCount(value) && value > 0;
const among = (...values: readonly unknown[]) => (value: unknown): boolean => values.includes(value);
const maybe = (value: unknown, check: (given: unknown) => boolean): boolean => value === undefined || check(value);
const isSmallText = (value: unknown): boolean => typeof value === 'string' && value.length <= 400;

const isCosts = (value: unknown): boolean => Array.isArray(value) && value.length <= PRICE_NAMES.length
  && value.every((price) => isObject(price) && isPrice(price.of) && isCount(price.amount) && price.amount >= 0 && isFlag(price.any));
const isGains = (value: unknown): boolean => Array.isArray(value) && value.length <= PRICE_NAMES.length
  && value.every((gain) => isObject(gain) && isPrice(gain.of) && isCount(gain.amount) && gain.amount >= 0 && isFlag(gain.all) && isFlag(gain.same) && maybe(gain.dice, (dice) => typeof dice === 'string' && DICE.test(dice)));
const isResult = (value: unknown): boolean => isObject(value) && isCount(value.least) && isCount(value.most) && isFlag(value.each) && isFlag(value.every) && isSmallText(value.text)
  && Array.isArray(value.options) && value.options.length <= PLAY_LIMITS.results && value.options.every((option) => isObject(option) && isCosts(option.cost) && isGains(option.gain));

const AFTER = among('duality', 'attack', 'damage', 'experience');
const TRAIT = among(...TRAIT_NAMES, 'spellcast');
const isTrigger = (value: unknown): boolean => isObject(value) && AFTER(value.after) && maybe(value.came, among('hope', 'fear', 'critical')) && maybe(value.die, among('hope', 'fear', 'either'))
  && maybe(value.shows, (shows) => shows === 'kept' || isCount(shows)) && maybe(value.only, among('success', 'failure')) && maybe(value.trait, TRAIT) && isFlag(value.melee) && isFlag(value.noHope);
const isDamageRules = (value: unknown): boolean => isObject(value) && maybe(value.more, among('once', 'again')) && maybe(value.ones, (ones) => ones === 'most' || isPositive(ones))
  && maybe(value.extra, isPositive) && maybe(value.again, isPositive) && maybe(value.pairs, among('double'))
  && maybe(value.tells, (tells) => isObject(tells) && (tells.shows === 'most' || isPositive(tells.shows)) && isSmallText(tells.text));
const isAgain = (value: unknown): boolean => isObject(value) && Object.hasOwn(AGAIN_TEXT, String(value.of)) && isFlag(value.advantage);
const isNext = (value: unknown): boolean => isObject(value) && isFlag(value.fear) && maybe(value.die, isPositive);

function isKeep(value: unknown): boolean {
  return isObject(value) && isName(value.id) && isName(value.name) && isName(value.label) && among('number', 'die', 'count', 'switch')(value.as)
    && isCount(value.least) && isCount(value.most) && value.least >= 0 && value.least <= value.most
    && maybe(value.start, isCount) && maybe(value.rules, isDamageRules);
}

const isTrack = (value: unknown): boolean => isObject(value) && isName(value.key) && typeof value.label === 'string' && value.label.length <= PLAY_LIMITS.text
  && isCount(value.max) && value.max >= 0 && (value.counts === 'up' || value.counts === 'down') && isFlag(value.fixed)
  && (value.of === undefined || isPrice(value.of));

function isUse(value: unknown): boolean {
  if (!isObject(value) || !isName(value.id) || !isName(value.name)) return false;
  return isCosts(value.cost) && isGains(value.gain)
    && maybe(value.limit, (limit) => isObject(limit) && isName(limit.id) && isPositive(limit.times) && PERIODS.has(limit.per))
    && maybe(value.roll, (roll) => isObject(roll) && isName(roll.name) && isCount(roll.bonus) && maybe(roll.difficulty, isCount) && maybe(roll.trait, TRAIT) && isFlag(roll.reaction) && isFlag(roll.attack))
    && maybe(value.damage, (damage) => isObject(damage) && typeof damage.dice === 'string' && DICE.test(damage.dice) && TIMES.has(damage.times) && isFlag(damage.other)
      && maybe(damage.type, among('physical', 'magic')) && maybe(damage.rules, isDamageRules))
    && isFlag(value.advantage) && maybe(value.experience, isCount)
    && maybe(value.weapon, isName) && isFlag(value.melee) && maybe(value.keep, isName) && maybe(value.when, isTrigger)
    && maybe(value.results, (results) => Array.isArray(results) && results.length <= PLAY_LIMITS.results && results.every(isResult))
    && isFlag(value.chain) && maybe(value.again, isAgain) && maybe(value.next, isNext) && isFlag(value.calms);
}

const isBoon = (value: unknown): value is Boon => isObject(value) && among(...TRAIT_NAMES, 'damage')(value.to) && maybe(value.value, isCount)
  && maybe(value.die, (die) => typeof die === 'string' && /^\d{1,2}d\d{1,3}$/.test(die)) && (value.until === 'roll' || value.until === 'rest');
const listOf = (value: unknown, most: number, check: (entry: unknown) => boolean): boolean => Array.isArray(value) && value.length <= most && value.every(check);

const isItem = (value: unknown): boolean => isObject(value) && isName(value.id) && isName(value.name) && among('weapon', 'armor', 'item')(value.kind) && isFlag(value.worn)
  && maybe(value.hand, among('primary', 'secondary', 'both')) && maybe(value.count, isPositive)
  && maybe(value.about, (about) => typeof about === 'string' && about.length <= PLAY_LIMITS.about) && maybe(value.says, (says) => typeof says === 'string' && says.length <= PLAY_LIMITS.says)
  && maybe(value.ways, (ways) => listOf(ways, PLAY_LIMITS.ways, (way) => listOf(way, PLAY_LIMITS.ways, isUse))) && maybe(value.boons, (boons) => listOf(boons, PLAY_LIMITS.ways, isBoon));

export function isCardPlay(value: unknown): value is CardPlay {
  return isObject(value)
    && Array.isArray(value.tracks) && value.tracks.length <= PLAY_LIMITS.tracks && value.tracks.every(isTrack)
    && Array.isArray(value.bonuses) && value.bonuses.length <= PLAY_LIMITS.bonuses && value.bonuses.every((bonus) => isObject(bonus) && isName(bonus.name) && isCount(bonus.value) && isFlag(bonus.experience))
    && Array.isArray(value.uses) && value.uses.length <= PLAY_LIMITS.uses && value.uses.every(isUse)
    && maybe(value.keeps, (keeps) => Array.isArray(keeps) && keeps.length <= PLAY_LIMITS.keeps && keeps.every(isKeep))
    && isFlag(value.duality) && isFlag(value.rests) && isFlag(value.deaths) && maybe(value.level, isPositive)
    && (value.proficiency === undefined || (isObject(value.proficiency) && isCount(value.proficiency.base) && (value.proficiency.key === undefined || isName(value.proficiency.key))))
    && maybe(value.gear, (gear) => listOf(gear, PLAY_LIMITS.items, isItem)) && maybe(value.casts, among(...TRAIT_NAMES))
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
      && (value.with === undefined || isRollWith(value.with)) && isFlag(value.critical) && isFlag(value.reaction)
      && maybe(value.roll, isName)
      && maybe(value.dice, (dice) => Array.isArray(dice) && dice.length <= PLAY_LIMITS.dice && dice.every((index) => isCount(index) && index >= 0));
    case 'keep': return isName(value.keep) && isCount(value.value) && value.value >= 0;
    case 'again': return isName(value.use);
    case 'gear': return isName(value.item) && (value.do === 'stow'
      || (value.do === 'wear' && maybe(value.away, (away) => listOf(away, PLAY_LIMITS.ways, isName)) && isFlag(value.danger))
      || (value.do === 'spend' && maybe(value.way, (way) => isCount(way) && way >= 0) && maybe(value.amount, isPositive)));
    case 'drop': return isName(value.boon);
    case 'rest': return isRestPlay(value);
    case 'death': return isDeathPlay(value);
    default: return false;
  }
}

const REASONS = among('used', 'not-held', 'busy', 'no-roll', 'no');

export function isPlayRefusal(value: unknown): value is PlayRefusal {
  return isObject(value) && (value.reason === 'short' ? isPrice(value.of) : REASONS(value.reason));
}

export function isCardState(value: unknown): value is CardState {
  return isObject(value) && isCounts(value.marks, PLAY_LIMITS.tracks) && maybe(value.used, (used) => isCounts(used, PLAY_LIMITS.uses)) && maybe(value.kept, (kept) => isCounts(kept, PLAY_LIMITS.keeps))
    && maybe(value.next, (next) => isObject(next) && maybe(next.fear, isPositive) && maybe(next.die, isPositive) && maybe(next.weapon, isName))
    && maybe(value.rest, isCardRest) && maybe(value.death, isCardDeath)
    && maybe(value.boons, (boons) => listOf(boons, PLAY_LIMITS.boons, (boon) => isBoon(boon) && isName((boon as Rec & Boon).id) && isName((boon as Rec & Boon).name)));
}

export const isRollFrom = (value: unknown): value is RollFrom => isObject(value) && isName(value.tokenId) && maybe(value.use, isName) && maybe(value.again, isName)
  && isFlag(value.experience) && isFlag(value.reaction) && isFlag(value.critical);
