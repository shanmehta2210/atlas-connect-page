/**
 * Rolls Atlas's formulas cannot say, made on the GM's side with random numbers of its own and published into Atlas's
 * log as any other: damage dice that behave as a weapon's or an ability's words have it ("a 1 deals 8 damage instead"),
 * a die rolled on until it falls (a Combo Die), and dice of a player's last roll rolled again. Pure but for the dice
 * themselves (`rollDie`), which a test hands in.
 */
import type { DiceRollResult } from '@atlas-vtt/api-types';
import type { DamageRules, DiceAgain } from '../../../../packages/atlas-host/src/sheets/diceText';
import { diceFormulaOf, poolsOf, type RolledDice } from '../../../../packages/atlas-host/src/sheets/cardPlay';
import { randomId } from '../ids';

/** One roll of a die: 1 up to its sides. */
export type RollDie = (sides: number) => number;

/** An even die: numbers past the last whole round of its sides are drawn again. */
export const rollDie: RollDie = (sides) => {
  const drawn = new Uint32Array(1);
  const even = Math.floor(0x1_0000_0000 / sides) * sides;
  do crypto.getRandomValues(drawn); while (drawn[0]! >= even);
  return (drawn[0]! % sides) + 1;
};

/** Most dice one roll may come to, however often they bring another. */
const MOST_DICE = 40;

export interface HandDie {
  die: string;
  value: number;
  max: number;
  /** Atlas's flags of a die: counted for nothing, or brought by the one before it. */
  dropped?: true;
  rerolled?: true;
  exploded?: true;
  negative?: true;
  /** A die's name and colour, under the names Atlas keeps them. */
  name?: string;
  colour?: string;
  color?: string;
  colorName?: string;
}

export interface HandRoll {
  rolls: HandDie[];
  modifiers: number;
  formula: string;
  total: number;
}

const counts = (die: HandDie): boolean => !die.dropped && !die.rerolled;
const sumOf = (rolls: readonly HandDie[]): number => rolls.reduce((sum, die) => (counts(die) ? sum + (die.negative ? -die.value : die.value) : sum), 0);
/** What a die counts by the rules: a 1 may count as more than it shows. */
const worthOf = (die: HandDie, { ones }: DamageRules): number => (die.value === 1 && ones !== undefined ? Math.max(1, ones === 'most' ? die.max : ones) : die.value);

/** What the rules make the standing dice count beyond their numbers, each named: "1 counts as 8", "Pairs doubled". */
function countedOver(rolls: readonly HandDie[], rules: DamageRules): Array<{ value: number; name: string }> {
  const standing = rolls.filter(counts);
  const worth = (die: HandDie): number => worthOf(die, rules);
  const over: Array<{ value: number; name: string }> = [];
  const ones = standing.reduce((sum, die) => sum + worth(die) - die.value, 0);
  if (ones > 0) over.push({ value: ones, name: `1 counts as ${worth(standing.find((die) => die.value === 1)!)}` });
  if (rules.pairs === 'double') {
    const twice = standing.filter((die) => standing.some((other) => other !== die && other.value === die.value)).reduce((sum, die) => sum + worth(die), 0);
    if (twice > 0) over.push({ value: twice, name: 'Pairs doubled' });
  }
  return over;
}

/** The roll of these dice as they lie, with what is added to them. */
function handRoll(dice: RolledDice, rolls: HandDie[]): HandRoll {
  const added = [...dice.added, ...countedOver(rolls, dice.rules)];
  const modifiers = added.reduce((sum, { value }) => sum + value, 0);
  return { rolls, modifiers, formula: diceFormulaOf({ ...dice, added }), total: sumOf(rolls) + modifiers };
}

/**
 * Damage dice by their rules, in this order: low ones are rolled again once, the lowest of a die too many is left out,
 * and each that stands on its highest face brings another.
 */
export function rollDamage(dice: RolledDice, roll: RollDie = rollDie): HandRoll {
  const { rules } = dice;
  const one = (sides: number, flags: Pick<HandDie, 'exploded'> = {}): HandDie => ({ die: `d${sides}`, value: roll(sides), max: sides, ...flags });
  const rolls: HandDie[] = [];
  for (const [index, { count, sides }] of poolsOf(dice).entries()) {
    for (let at = 0; at < count + (index === 0 ? rules.extra ?? 0 : 0); at += 1) {
      const first = one(sides);
      if (rules.again && first.value <= rules.again && first.value < sides) rolls.push({ ...first, rerolled: true }, one(sides));
      else rolls.push(first);
    }
  }
  // A 1 that counts as more is not the lowest.
  for (const low of rolls.filter(counts).sort((a, b) => worthOf(a, rules) - worthOf(b, rules)).slice(0, rules.extra ?? 0)) low.dropped = true;
  if (rules.more) {
    for (let at = 0; at < rolls.length && rolls.length < MOST_DICE; at += 1) {
      const die = rolls[at]!;
      // The die it brings comes right after it, and brings one itself only where the rule goes on.
      if (counts(die) && die.max > 1 && die.value === die.max && (rules.more === 'again' || !die.exploded)) rolls.splice(at + 1, 0, one(die.max, { exploded: true }));
    }
  }
  return handRoll(dice, rolls);
}

/** A die rolled on until it shows less than the time before; every one counts, that one too. */
export function rollChain(sides: number, roll: RollDie = rollDie): HandRoll {
  const rolls: HandDie[] = [];
  do rolls.push({ die: `d${sides}`, value: roll(sides), max: sides });
  while (rolls.length < MOST_DICE && (rolls.length < 2 || rolls.at(-1)!.value >= rolls.at(-2)!.value));
  return { rolls, modifiers: 0, formula: `${rolls.length}d${sides}`, total: sumOf(rolls) };
}

const nameOf = (die: HandDie): string => (die.colorName ?? die.name ?? '').trim().toLowerCase();
const stands = (die: HandDie): boolean => counts(die) && !die.exploded;

export interface AgainAsked extends DiceAgain {
  /** Dice the player picked, by their places in the roll as it was logged. */
  dice?: readonly number[];
}

/** The die an advantage adds to the Duality Dice, or a disadvantage takes off. */
const SIDE_DIE = 6;

/**
 * A roll with some of its dice rolled again: each new die right after the one it takes the place of, which counts no
 * more. Null where the roll has no such dice. `damage`: how that roll's dice behave, for what they count anew.
 */
export function rollAgain(before: Pick<DiceRollResult, 'rolls' | 'modifiers' | 'formula'>, asked: AgainAsked, damage: RolledDice | null, roll: RollDie = rollDie): (HandRoll & { advantage?: 'advantage' | null }) | null {
  const dice = before.rolls as readonly HandDie[];
  const hope = dice.findIndex((die) => stands(die) && !die.negative && nameOf(die) === 'hope');
  const fear = dice.findIndex((die) => stands(die) && !die.negative && nameOf(die) === 'fear');
  const again = (places: ReadonlySet<number>, from: readonly HandDie[] = dice): HandDie[] => from.flatMap((die, at) => {
    if (!places.has(at)) return [{ ...die }];
    // An explosion's die replaced is a die like any: only the one it stands in for was brought by another.
    return [{ ...die, rerolled: true as const }, { ...die, value: roll(die.max) }];
  });
  const kept = (rolls: HandDie[]): HandRoll => ({ rolls, modifiers: before.modifiers, formula: before.formula, total: sumOf(rolls) + before.modifiers });
  const picked = new Set(asked.dice ?? []);
  if (asked.of === 'damage') {
    const places = new Set([...picked].filter((at) => dice[at] !== undefined && counts(dice[at])));
    if (places.size === 0) return null;
    const rolls = again(places);
    return damage ? handRoll(damage, rolls) : kept(rolls);
  }
  if (hope < 0 || fear < 0) return null;
  switch (asked.of) {
    case 'hope': return kept(again(new Set([hope])));
    case 'fear': return kept(again(new Set([fear])));
    case 'either': return picked.has(hope) || picked.has(fear) ? kept(again(new Set([picked.has(hope) ? hope : fear]))) : null;
    case 'duality': return kept(again(new Set([hope, fear])));
    case 'swap': return kept(dice.map((die, at) => ({ ...die, value: at === hope ? dice[fear]!.value : at === fear ? dice[hope]!.value : die.value })));
    case 'all': {
      const all = again(new Set(dice.flatMap((die, at) => (stands(die) ? [at] : []))));
      if (!asked.advantage) return kept(all);
      // With advantage: it takes back a disadvantage, and adds its die where the roll had neither.
      const side = all.filter((die) => stands(die) && nameOf(die) === '');
      const against = side.some((die) => die.negative);
      const rolls = against ? all.filter((die) => !die.negative) : side.length > 0 ? all : [...all, { die: `d${SIDE_DIE}`, value: roll(SIDE_DIE), max: SIDE_DIE }];
      return { ...kept(rolls), advantage: against ? null : 'advantage' };
    }
  }
}

/** A roll made by hand as Atlas logs one: under the player's name, named after the ability it is for. */
export function publishedRoll(roll: HandRoll, rolledBy: string, ability: string | undefined, more: Partial<DiceRollResult> = {}): DiceRollResult {
  return {
    ...more, id: randomId(), timestamp: Date.now(), formula: roll.formula, rolls: roll.rolls, modifiers: roll.modifiers, total: roll.total, rolledBy,
    source: { type: 'statblock', tokenName: rolledBy, ...(ability ? { abilityName: ability } : {}) },
  };
}
