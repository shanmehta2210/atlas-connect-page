/**
 * What a player's own roll brings them to take, by the abilities on their sheet: the Hope of a roll with Hope, the
 * benefit of a number they chose, the die a weapon asks for after its attack and what the number on it means, dice that
 * may be rolled again. Read off the sheet (`cardPlay.ts`) by what its words say, never by a name. Each is a row of the
 * sheet's bar with a button for each way; nothing is taken by itself. Pure; shared with the web page.
 */
import { traitIn, type AbilityGain, type AbilityPrice, type TraitName } from '../../../../packages/atlas-host/src/sheets/abilityText';
import {
  damageRulesOf, dealsDamage, gained, keptNumber, keptOf, priceText, settleUse, trackFor, useText,
  type CardPlay, type CardState, type CardUse,
} from '../../../../packages/atlas-host/src/sheets/cardPlay';
import type { DiceLogEntry } from '../tools/toolMessages';
import { DUALITY_TEXT, dualityOutcome } from './dualityRoll';

/** A roll of the player's own as it lies on the table. `past`: what it can bring no more, for the hero had no room for it while it lay there. */
export type LandedRoll = Pick<DiceLogEntry, 'id' | 'dice' | 'total' | 'ability' | 'from'> & { past?: readonly AbilityGain['of'][] };

/** What a button of an offer does: takes and gives on the sheet's tracks, or uses an ability of it. */
export type OfferDoes =
  | { kind: 'settle'; cost: AbilityPrice[]; gain: AbilityGain[] }
  | { kind: 'use'; use: string; dice?: number[] }
  /** Does a move of the hero's rest (`restOffers.ts`). */
  | { kind: 'rest'; at: number; ally?: true; together?: true }
  /** Opens the choice of a death move, or of what is cleared after one. */
  | { kind: 'death' };

export interface RollOffer {
  id: string;
  label: string;
  /** More of the ability's own words. */
  text?: string;
  buttons: Array<{ text: string; does: OfferDoes }>;
  /** It may be done after any such roll, so it stands back behind what this one brought. */
  quiet?: true;
  /** Dice to pick from first, by their places in the roll, with what they show. */
  picks?: Array<{ at: number; value: number }>;
}

type Die = LandedRoll['dice'][number];
const counts = (die: Die): boolean => !die.dropped && !die.rerolled;
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** "a 7", "an 8". */
const oneOf = (value: number): string => `${/^(?:8|11|18|8\d)$/.test(String(value)) ? 'an' : 'a'} ${value}`;
const useOf = (play: CardPlay, roll: LandedRoll): CardUse | undefined => play.uses.find((use) => use.id === roll.from?.use);

/** The place of the Hope or the Fear Die in a roll, the one that counts; -1 without one. */
const placeOf = (roll: LandedRoll, name: 'hope' | 'fear'): number =>
  roll.dice.findIndex((die) => counts(die) && !die.negative && !die.exploded && die.colorName?.trim().toLowerCase() === name);

const traitOf = (roll: LandedRoll, by: CardUse | undefined): TraitName | 'spellcast' | undefined =>
  by?.roll?.trait ?? (/\bspell ?cast/i.test(roll.ability ?? '') ? 'spellcast' : traitIn(roll.ability ?? ''));

/** Whether `gain` would change anything: a hero with all their Hope has no use for one more, nor is one kept for them until they spend some. */
const brings = (play: CardPlay, state: CardState, gain: readonly AbilityGain[], roll?: LandedRoll): boolean => gain.some(({ of, amount, dice }) => {
  if (roll?.past?.includes(of)) return false;
  const track = trackFor(play, of);
  return track === undefined || (dice === undefined ? gained(track, state, amount) : gained(track, state, 1)) !== keptOf(track, state);
});

/** `roll` with what it can bring no more, by the hero's values now: a Hope that found no room when the roll landed, or since, is lost. */
export function withPast(play: CardPlay, state: CardState, roll: LandedRoll): LandedRoll {
  const full = play.tracks.flatMap(({ of }) => (of && !roll.past?.includes(of) && !brings(play, state, [{ of, amount: 1 }]) ? [of] : []));
  return full.length === 0 ? roll : { ...roll, past: [...roll.past ?? [], ...full] };
}

/** What the numbers of a roll are called in an offer of `use`; null where they are not what it waits for. */
function shownIn(play: CardPlay, state: CardState, use: CardUse, roll: LandedRoll): string | null {
  const { when } = use;
  if (when?.shows === undefined) return '';
  const number = when.shows === 'kept' ? keptNumber(play, state, use.keep) : when.shows;
  const names = when.die === 'hope' ? ['hope'] as const : when.die === 'fear' ? ['fear'] as const : ['hope', 'fear'] as const;
  const found = names.filter((name) => roll.dice[placeOf(roll, name)]?.value === number);
  if (number === null || found.length === 0) return null;
  return found.length === 2 ? `${oneOf(number)} on both dice` : `${oneOf(number)} on the ${capital(found[0]!)} Die`;
}

/** Why `use` may be used now that `roll` landed, in a few words; null where it may not. Only the table knows whether an attack hit. */
function reasonFor(play: CardPlay, state: CardState, use: CardUse, roll: LandedRoll): string | null {
  const { when } = use;
  if (!when) return null;
  const by = useOf(play, roll);
  const outcome = dualityOutcome(roll.dice);
  const attack = by?.roll?.attack === true;
  const fits = when.after === 'damage' ? by !== undefined && dealsDamage(by)
    : outcome !== null && (when.after === 'attack' ? attack : when.after === 'experience' ? roll.from?.experience === true : true);
  if (!fits || (use.weapon !== undefined && use.weapon !== by?.weapon) || (when.melee && !by?.melee)) return null;
  // A reaction roll comes with neither Hope nor Fear, and is no critical success to gain from.
  if (when.came && (roll.from?.reaction === true || when.came !== outcome)) return null;
  if (when.trait && when.trait !== traitOf(roll, by)) return null;
  const hope = trackFor(play, 'hope');
  if (when.noHope && hope && keptOf(hope, state) > 0) return null;
  const shown = shownIn(play, state, use, roll);
  if (shown === null) return null;
  const came = when.came ? DUALITY_TEXT[when.came].toLowerCase().replace(/hope|fear/, capital) : '';
  const only = when.only === 'success' ? (attack ? 'if it hits' : 'if it succeeds') : when.only === 'failure' ? (attack ? 'if it misses' : 'if it fails') : '';
  return [shown, came, only].filter(Boolean).join(', ');
}

/** Whether an ability is one to be reminded of when its roll lands: it looks at the numbers, asks for dice or changes them, or is the weapon's. */
const isReminder = (use: CardUse): boolean => use.when !== undefined && !use.cost.some((price) => price.any)
  && (use.when.shows !== undefined || use.when.came !== undefined || use.weapon !== undefined || use.when.after === 'damage'
    || [use.results, use.chain, use.again, use.next, use.calms].some((what) => what !== undefined));

const useButton = (play: CardPlay, state: CardState, use: CardUse): RollOffer['buttons'][number] => ({ text: useText(play, use, state), does: { kind: 'use', use: use.id } });

/** What the roll itself brings: a Hope, and on a critical success a Stress cleared too. */
function outcomeOffer(play: CardPlay, state: CardState, roll: LandedRoll): RollOffer[] {
  const outcome = roll.from?.reaction ? null : dualityOutcome(roll.dice);
  if (outcome === null || outcome === 'fear') return [];
  const gain: AbilityGain[] = (outcome === 'critical' ? ['hope', 'stress'] as const : ['hope'] as const)
    .map((of) => ({ of, amount: 1 })).filter((one) => trackFor(play, one.of) !== undefined && brings(play, state, [one], roll));
  return gain.length === 0 ? [] : [{ id: `${roll.id}/outcome`, label: capital(DUALITY_TEXT[outcome]), buttons: [{ text: priceText({ cost: [], gain }), does: { kind: 'settle', cost: [], gain } }] }];
}

/** What the numbers on an ability's own dice mean. */
function resultOffers(play: CardPlay, state: CardState, roll: LandedRoll): RollOffer[] {
  const by = useOf(play, roll);
  if (!by?.results || by.roll) return [];
  const dice = roll.dice.filter(counts);
  const label = `${by.name}: ${dice.length === 1 ? oneOf(dice[0]!.value) : dice.map(({ value }) => value).join(', ')}`;
  return by.results.flatMap((result, index) => {
    const hits = dice.filter(({ value }) => value >= result.least && value <= result.most).length;
    if (hits === 0 || (result.every && hits < dice.length)) return [];
    const times = result.each ? hits : 1;
    const buttons = result.options.filter(({ cost, gain }) => cost.length + gain.length > 0 && !gain.some((one) => one.dice) && (cost.length > 0 || brings(play, state, gain, roll))).map(({ cost, gain }) => ({
      text: priceText({ cost, gain }, times),
      does: { kind: 'settle' as const, cost: cost.map((price) => ({ ...price, amount: price.amount * times })), gain: gain.map((one) => ({ ...one, amount: one.amount * times })) },
    }));
    return [{ id: `${roll.id}/result-${index}`, label, text: result.text, buttons }];
  });
}

/** The abilities that wait for such a roll, a row for each name. `over`: its damage was rolled already. */
function abilityOffers(play: CardPlay, state: CardState, roll: LandedRoll, over: boolean): RollOffer[] {
  const rows = new Map<string, RollOffer>();
  for (const use of play.uses) {
    if (over && (use.next || use.again)) continue;
    // What only rolls dice again has a row of its own, but for one the numbers call for ("when you roll a 1, you can reroll it").
    if (!isReminder(use) || (use.again && use.when?.shows === undefined)) continue;
    const reason = reasonFor(play, state, use, roll);
    if (reason === null || 'refused' in settleUse(play, use, state)) continue;
    const worth = use.gain.length === 0 || use.cost.length > 0 || brings(play, state, use.gain, roll);
    // A number that came up is told even where the hero has no use for what it brings, so they see it was looked for.
    if (!worth && use.when?.shows === undefined) continue;
    const label = reason ? `${use.name}: ${reason}` : use.name;
    const row = rows.get(label) ?? { id: `${roll.id}/${use.id}`, label, buttons: [] };
    rows.set(label, row);
    if (worth) row.buttons.push(useButton(play, state, use));
    if (row.buttons.length === 0) row.text = 'Nothing to gain right now.';
    else delete row.text;
  }
  return [...rows.values()];
}

/** What rolls dice of this roll again, in one row; damage dice are picked first. A critical success is left as it is. */
function againOffers(play: CardPlay, state: CardState, roll: LandedRoll): RollOffer[] {
  const outcome = dualityOutcome(roll.dice);
  if (outcome === 'critical') return [];
  const uses = play.uses.filter((use) => use.again && use.when?.shows === undefined && reasonFor(play, state, use, roll) !== null && !('refused' in settleUse(play, use, state))
    && (use.again.of !== 'swap' || outcome === 'fear'));
  const named = (use: CardUse, die = ''): string => [`${use.name}${die}`, priceText(use)].filter(Boolean).join(' \u00b7 ');
  const buttons = uses.filter((use) => use.again!.of !== 'damage').flatMap((use): RollOffer['buttons'] => {
    if (use.again!.of !== 'either') return [{ text: named(use), does: { kind: 'use', use: use.id } }];
    return (['hope', 'fear'] as const).map((name) => ({ text: named(use, `, ${capital(name)} Die`), does: { kind: 'use', use: use.id, dice: [placeOf(roll, name)] } }));
  });
  const damage = uses.filter((use) => use.again!.of === 'damage');
  const picks = roll.dice.flatMap((die, at) => (counts(die) ? [{ at, value: die.value }] : []));
  return [
    ...(buttons.length > 0 ? [{ id: `${roll.id}/again`, label: 'Roll again?', quiet: true as const, buttons }] : []),
    ...(damage.length > 0 ? [{ id: `${roll.id}/dice`, label: 'Roll dice again?', quiet: true as const, picks, buttons: damage.map((use) => ({ text: named(use), does: { kind: 'use' as const, use: use.id } })) }] : []),
  ];
}

/** What the target of a damage roll suffers besides, by the numbers on its dice. */
function targetOffers(play: CardPlay, state: CardState, roll: LandedRoll): RollOffer[] {
  const by = useOf(play, roll);
  if (!by || !dealsDamage(by)) return [];
  const { tells } = damageRulesOf(play, by, state);
  const shown = tells && roll.dice.some((die) => counts(die) && die.value === (tells.shows === 'most' ? Number(die.die.slice(1)) : tells.shows));
  return shown ? [{ id: `${roll.id}/target`, label: by.name, text: tells.text, buttons: [] }] : [];
}

/** What the player's rolls that still lie on the table bring now, in the order to read them. */
export function rollOffers(play: CardPlay, state: CardState, rolls: readonly LandedRoll[]): RollOffer[] {
  if (!play.duality) return [];
  const dealt = rolls.some((roll) => { const by = useOf(play, roll); return by !== undefined && dealsDamage(by); });
  return rolls.flatMap((roll) => {
    // Once the damage lies there, the attack is not rolled again, and no Fear Die is paid for any more.
    const over = dealt && dualityOutcome(roll.dice) !== null;
    return [
      ...outcomeOffer(play, state, roll), ...resultOffers(play, state, roll), ...targetOffers(play, state, roll),
      ...abilityOffers(play, state, roll, over), ...(over ? [] : againOffers(play, state, roll)),
    ];
  });
}

/**
 * The rolls on the table once `roll` lands: a new check begins anew, new damage takes the place of the last, a die for
 * an ability joins them, and dice rolled again take the place of the roll they are of.
 */
export function withLanded(play: CardPlay, rolls: readonly LandedRoll[], roll: LandedRoll): LandedRoll[] {
  const again = roll.from?.again;
  if (again !== undefined && rolls.some(({ id }) => id === again)) return rolls.map((other) => (other.id === again ? roll : other));
  if (dualityOutcome(roll.dice) !== null) return [roll];
  const by = useOf(play, roll);
  if (!by) return [...rolls];
  if (dealsDamage(by)) return [...rolls.filter((other) => dualityOutcome(other.dice) !== null), roll];
  return [...rolls.filter((other) => other.from?.use !== by.id), roll];
}

/** The damage of an attack with what was rolled to it since ("14 + 9 = 23"); empty where nothing was. */
export function damageText(play: CardPlay, rolls: readonly LandedRoll[]): string {
  const first = rolls.find((roll) => { const by = useOf(play, roll); return by !== undefined && dealsDamage(by); });
  const more = rolls.filter((roll) => { const by = useOf(play, roll); return by?.damage !== undefined && !by.damage.other && !dealsDamage(by); });
  if (!first || more.length === 0) return '';
  const totals = [first, ...more].map(({ total }) => total);
  return `Damage in all: ${totals.join(' + ')} = ${totals.reduce((sum, total) => sum + total, 0)}`;
}

/** What a roll for an ability says where its numbers bring nothing, so the player sees it was looked at: "Reloading: a 4, nothing happens."; empty otherwise. */
export function nothingText(play: CardPlay, state: CardState, roll: LandedRoll): string {
  const by = useOf(play, roll);
  if (!by?.results || by.roll || resultOffers(play, state, roll).length > 0) return '';
  return `${by.name}: ${roll.dice.filter(counts).map(({ value }) => value).join(', ')}, nothing happens.`;
}
