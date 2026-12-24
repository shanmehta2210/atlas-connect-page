import { describe, expect, it } from 'vitest';
import { boonsIn } from '../../../packages/atlas-host/src/sheets/itemText';

describe('bonuses for a while from things used up', () => {
  it.each([
    ['You gain a +1 bonus to your next Agility Roll.', [{ to: 'agility', value: 1, until: 'roll' }]],
    ['Until your next rest, you have a +2 bonus to Strength and a -1 penalty to Finesse.', [{ to: 'strength', value: 2, until: 'rest' }, { to: 'finesse', value: -1, until: 'rest' }]],
    ['Rub it on a blade to add a d6 to your next damage roll with it.', [{ to: 'damage', die: '1d6', until: 'roll' }]],
    ['You have a +2 bonus to Strength.', []], ['Clear 1d4 Stress.', []], ['', []],
  ])('%s', (text, boons) => { expect(boonsIn(text)).toEqual(boons); });
});
