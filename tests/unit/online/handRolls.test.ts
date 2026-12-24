import { describe, expect, it } from 'vitest';
import type { DamageRules } from '../../../packages/atlas-host/src/sheets/diceText';
import type { RolledDice } from '../../../packages/atlas-host/src/sheets/cardPlay';
import { rollAgain, rollChain, rollDamage, rollDie, type HandDie } from '../../../src/app/online/tools/handRolls';

/** Dice that fall as told, one after the other. */
const falls = (...values: number[]) => () => values.shift() ?? 1;
const dice = (count: number, sides: number, rules: DamageRules = {}, more: Partial<RolledDice> = {}): RolledDice => ({ count, sides, added: [], rules, ...more });
const shown = (rolls: readonly HandDie[]): string[] => rolls.map((die) => `${die.die}:${die.value}${die.dropped ? ' dropped' : ''}${die.rerolled ? ' again' : ''}${die.exploded ? ' more' : ''}`);

describe('a die', () => {
  it('shows each of its faces and nothing else', () => {
    const seen = new Set(Array.from({ length: 400 }, () => rollDie(6)));
    expect([...seen].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('damage dice by their rules', () => {
  it('are added up with what goes with them, each size of them', () => {
    const roll = rollDamage(dice(2, 8, {}, { more: [{ count: 2, sides: 6 }], added: [{ value: 3 }, { value: 28, name: 'Critical' }] }), falls(8, 3, 6, 1));
    expect(roll).toMatchObject({ formula: '2d8+2d6+3+28[Critical]', modifiers: 31, total: 49 });
    expect(shown(roll.rolls)).toEqual(['d8:8', 'd8:3', 'd6:6', 'd6:1']);
  });

  it('bring another one on their highest face, once or on and on', () => {
    expect(shown(rollDamage(dice(1, 10, { more: 'once' }), falls(10, 10, 10)).rolls)).toEqual(['d10:10', 'd10:10 more']);
    const on = rollDamage(dice(1, 10, { more: 'again' }), falls(10, 10, 4));
    expect([shown(on.rolls), on.total]).toEqual([['d10:10', 'd10:10 more', 'd10:4 more'], 24]);
    // Even dice that always show it come to an end.
    expect(rollDamage(dice(2, 6, { more: 'again' }), () => 6).rolls).toHaveLength(40);
  });

  it('leave out the lowest of one too many, roll low ones again and count a 1 as more', () => {
    const most = rollDamage(dice(2, 12, { extra: 1 }, { added: [{ value: 2 }] }), falls(5, 2, 11));
    expect([shown(most.rolls), most.total]).toEqual([['d12:5', 'd12:2 dropped', 'd12:11'], 18]);
    const again = rollDamage(dice(2, 6, { again: 2 }), falls(2, 1, 5));
    expect([shown(again.rolls), again.total]).toEqual([['d6:2 again', 'd6:1', 'd6:5'], 6]);
    expect(rollDamage(dice(2, 6, { ones: 8 }), falls(1, 4))).toMatchObject({ formula: '2d6+7[1 counts as 8]', total: 12 });
    expect(rollDamage(dice(2, 10, { ones: 'most' }), falls(1, 1)).total).toBe(20);
    // A 1 that counts as 12 is not the lowest of one too many.
    const both = rollDamage(dice(1, 12, { extra: 1, ones: 'most' }), falls(1, 4));
    expect([shown(both.rolls), both.total]).toEqual([['d12:1', 'd12:4 dropped'], 12]);
  });

  it('count double where they show the same', () => {
    expect(rollDamage(dice(3, 6, { pairs: 'double' }), falls(4, 4, 2))).toMatchObject({ formula: '3d6+8[Pairs doubled]', total: 18 });
  });
});

describe('a die rolled on until it falls', () => {
  it('counts every roll, the lower one too', () => {
    expect(rollChain(4, falls(2, 3, 3, 1))).toMatchObject({ formula: '4d4', total: 9 });
    expect(rollChain(4, falls(4, 1)).total).toBe(5);
    expect(rollChain(4, () => 4).rolls).toHaveLength(40);
  });
});

describe('dice of a roll rolled again', () => {
  const duality = (hope: number, fear: number, ...others: HandDie[]) => ({
    rolls: [{ die: 'd12', value: hope, max: 12, colorName: 'Hope' }, { die: 'd12', value: fear, max: 12, colorName: 'Fear' }, ...others], modifiers: 2, formula: '1d12+1d12+2',
  });

  it('keep what they showed, struck out, and count anew', () => {
    const roll = rollAgain(duality(3, 8), { of: 'hope' }, null, falls(11))!;
    expect([shown(roll.rolls), roll.total]).toEqual([['d12:3 again', 'd12:11', 'd12:8'], 21]);
    expect(rollAgain(duality(3, 8), { of: 'duality' }, null, falls(5, 6))!.total).toBe(13);
    expect(rollAgain(duality(3, 8), { of: 'swap' }, null)!.rolls.map(({ value }) => value)).toEqual([8, 3]);
  });

  it('are the one the player picked, where they may choose', () => {
    expect(shown(rollAgain(duality(3, 8), { of: 'either', dice: [1] }, null, falls(2))!.rolls)).toEqual(['d12:3', 'd12:8 again', 'd12:2']);
    expect(rollAgain(duality(3, 8), { of: 'either' }, null)).toBeNull();
    expect(rollAgain(duality(3, 8), { of: 'either', dice: [7] }, null)).toBeNull();
  });

  it('go with advantage where the words say so: it takes back a disadvantage, or brings its die', () => {
    const plain = rollAgain(duality(3, 8), { of: 'all', advantage: true }, null, falls(4, 5, 6))!;
    expect([plain.total, plain.advantage]).toEqual([17, 'advantage']);
    const against = rollAgain(duality(3, 8, { die: 'd6', value: 5, max: 6, negative: true }), { of: 'all', advantage: true }, null, falls(4, 5, 6))!;
    expect([against.total, against.advantage]).toEqual([11, null]);
  });

  it('of a damage roll keep to its rules, and a die that is out already is none to roll', () => {
    const rules = dice(2, 6, { ones: 8 });
    const before = rollDamage(rules, falls(1, 4));
    const roll = rollAgain(before, { of: 'damage', dice: [0] }, rules, falls(3))!;
    expect(roll).toMatchObject({ formula: '2d6', modifiers: 0, total: 7 });
    expect(rollAgain(roll, { of: 'damage', dice: [0] }, rules)).toBeNull();
  });

  it('are none where the roll was no roll of Hope and Fear', () => {
    expect(rollAgain({ rolls: [{ die: 'd20', value: 4, max: 20 }], modifiers: 0, formula: '1d20' }, { of: 'hope' }, null)).toBeNull();
  });
});
