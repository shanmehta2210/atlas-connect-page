import { describe, expect, it } from 'vitest';
import { abilityUses } from '../../../packages/atlas-host/src/sheets/abilityText';
import { damageRulesIn, keepIn, switchIn, triggerIn } from '../../../packages/atlas-host/src/sheets/diceText';

const uses = (text: string) => abilityUses(text);
const only = (text: string) => {
  const found = uses(text);
  expect(found).toHaveLength(1);
  return found[0]!;
};

describe('the roll an ability looks at', () => {
  it.each([
    ['When you roll that number on a Duality Die', { after: 'duality', die: 'either', shows: 'kept' }],
    ['When you roll a 9 on your Fear Die', { after: 'duality', die: 'fear', shows: 9 }],
    ['When you critically succeed on a Melee weapon attack', { after: 'attack', came: 'critical', melee: true }],
    ['When you roll with Fear', { after: 'duality', came: 'fear' }],
    ['When you fail with Fear', { after: 'duality', came: 'fear', only: 'failure' }],
    ['After you make an attack', { after: 'attack' }],
    ['On a successful attack', { after: 'attack', only: 'success' }],
    ['After rolling damage on a successful attack with a Melee weapon', { after: 'damage', melee: true }],
    ['When you make an Agility Roll', { after: 'duality', trait: 'agility' }],
    ['When you use an Experience', { after: 'experience' }],
    ['When you have 0 Hope and the GM would gain a Fear', { after: 'duality', came: 'fear', noHope: true }],
  ])('%s', (words, trigger) => {
    const text = `${words}, you can mark a Stress.`;
    expect(triggerIn(text, text.indexOf('you can'))).toEqual(trigger);
  });

  it('is none where the words speak of no roll', () => {
    expect(triggerIn('When you take a long rest, you can mark a Stress.', 30)).toBeUndefined();
  });
});

describe('what the numbers on dice bring', () => {
  it('goes with the die rolled before, and has no button of its own', () => {
    const use = only('On a successful attack, roll a d4. On a result of 4, gain a Hope.');
    expect(use).toMatchObject({
      when: { after: 'attack', only: 'success' }, damage: { dice: '1d4', other: true },
      results: [{ least: 4, most: 4, options: [{ cost: [], gain: [{ of: 'hope', amount: 1 }] }] }],
    });
  });

  it('reads "or higher" up to the highest face', () => {
    expect(only('When you use an Experience, roll a d6. On a result of 5 or higher, you can use it without spending Hope.').results).toMatchObject([{ least: 5, options: [{ gain: [{ of: 'hope', amount: 1 }] }] }]);
  });

  it('rolls a die on until it falls, for one price', () => {
    const text = 'After rolling damage on a successful attack with a Melee weapon, you can mark a Stress to start a wave. When you do, roll your Wave Die and note the result, then continue rolling your Wave Die until the result of your latest roll is lower than the roll that preceded it.';
    expect(only(text)).toMatchObject({ cost: [{ of: 'stress', amount: 1 }], chain: true, when: { after: 'damage', melee: true } });
    expect(keepIn(`${text} Your Wave Die starts as a d4.`)).toMatchObject({ as: 'die', label: 'Wave Die', start: 4 });
  });

  it('rolls dice of the last roll again, or changes them about', () => {
    expect(only('When you make a Finesse Roll, you can spend 2 Hope to reroll your Hope Die.')).toMatchObject({ cost: [{ of: 'hope', amount: 2 }], again: { of: 'hope' }, when: { after: 'duality', trait: 'finesse' } });
    expect(only('Once per rest, you can reroll any number of your damage dice.')).toMatchObject({ again: { of: 'damage' }, when: { after: 'damage' }, limit: { times: 1, per: 'rest' } });
  });
});

describe('how damage dice behave', () => {
  it.each([
    ['When you roll the maximum value on a damage die, roll an additional damage die.', { more: 'once' }],
    ['When you roll a 1 on a damage die, it deals 8 damage instead.', { ones: 8 }],
    ['When you roll a 1 on a damage die, you can treat it as the highest value on the die instead.', { ones: 'most' }],
    ['On a successful attack, roll an additional damage die and discard the lowest result.', { extra: 1 }],
  ])('%s', (text, rules) => {
    expect(damageRulesIn(text)).toEqual(rules);
  });

  it('is a switch where an ability of the hero says it, on from the start where there is nothing to choose', () => {
    expect(switchIn('When you roll a 1 on a damage die, you can treat it as the highest value on the die instead.')).toMatchObject({ as: 'switch', rules: { ones: 'most' } });
    expect(damageRulesIn('Roll with advantage while you stand in water.')).toBeNull();
  });
});

describe('the number a hero keeps', () => {
  it('is one they choose between two, and has no start', () => {
    const keep = keepIn('Choose a number between 1 and 12. When you roll that number on a Duality Die, gain a Hope.');
    expect(keep).toMatchObject({ as: 'number', least: 1, most: 12 });
    expect(keep?.start).toBeUndefined();
    expect(keepIn('Mark a Stress to breathe.')).toBeNull();
  });
});
