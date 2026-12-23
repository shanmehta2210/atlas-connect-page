import { describe, expect, it } from 'vitest';
import { DiceTray, standardRollOf } from '../../../src/app/online/page/diceTray';
import { MAX_MODIFIER } from '@atlas-vtt/shared/rules';
import { DICE_LIMITS } from '../../../src/app/online/tools/toolMessages';

describe("the join page dice tray (Atlas's tray rules)", () => {
  it("writes Atlas's tray formula, dice in ascending order whatever the picking order", () => {
    const tray = new DiceTray();
    expect(tray.formula()).toBe('');
    tray.add(20);
    tray.add(6);
    tray.add(6);
    tray.step(3);
    expect(tray.formula()).toBe('2d6 + 1d20 + 3');
    expect(tray.roll()).toEqual({ dice: { d6: 2, d20: 1 }, modifier: 3 });
  });

  it('holds at most the 20 dice the GM accepts, and a modifier within ±20', () => {
    const tray = new DiceTray();
    for (let i = 0; i < 25; i++) tray.add(6);
    expect(tray.total()).toBe(DICE_LIMITS.dicePerRoll);
    expect(tray.canAdd(4)).toBe(false);
    for (let i = 0; i < 30; i++) tray.step(-1);
    expect(tray.modifier).toBe(-MAX_MODIFIER);
  });

  it('takes one back, rolls nothing without dice, and clears dice and modifier', () => {
    const tray = new DiceTray();
    expect(tray.remove(8)).toBe(false);
    tray.add(8);
    expect(tray.remove(8)).toBe(true);
    tray.step(2);
    expect(tray.roll()).toBeNull();
    expect(tray.isEmpty()).toBe(false);
    tray.clear();
    expect(tray.isEmpty()).toBe(true);
  });
});

describe('the side of a tray roll (advantage or disadvantage)', () => {
  it('applies to one d20 alone, and is the roll that carries it', () => {
    const tray = new DiceTray();
    expect(tray.canChooseSide()).toBe(false);
    tray.add(20);
    expect(tray.canChooseSide()).toBe(true);
    tray.chooseSide('disadvantage');
    expect(tray.side).toBe('disadvantage');
    tray.step(2);
    expect(tray.roll()).toEqual({ dice: { d20: 1 }, modifier: 2, advantage: 'disadvantage' });
    tray.chooseSide(null);
    expect(tray.roll()).toEqual({ dice: { d20: 1 }, modifier: 2 });
  });

  it('is dropped while the tray holds anything else, and comes back with the lone d20, until it is cleared', () => {
    const tray = new DiceTray();
    tray.add(20);
    tray.chooseSide('advantage');
    tray.add(6);
    expect(tray.side).toBeNull();
    expect(tray.roll()).toEqual({ dice: { d20: 1, d6: 1 }, modifier: 0 });
    tray.remove(6);
    expect(tray.side).toBe('advantage');
    tray.clear();
    tray.add(20);
    expect(tray.side).toBeNull();
    tray.add(20);
    tray.chooseSide('advantage');
    expect(tray.canChooseSide()).toBe(false);
    expect(tray.roll()?.advantage).toBeUndefined();
  });
});

describe("the game's own roll, while no die is picked", () => {
  const duality = { defaultRoll: '2d12', crit: 'doubles' } as const;

  it('reads it from the GM\'s dice rules, and calls the two d12 by the name the players know', () => {
    expect(standardRollOf(duality)).toEqual({ die: 12, count: 2, name: 'Hope & Fear' });
    expect(standardRollOf({ defaultRoll: '1d20', crit: 'natural' })).toEqual({ die: 20, count: 1, name: '1d20' });
    expect(standardRollOf({ defaultRoll: 'd20', crit: 'natural' })).toEqual({ die: 20, count: 1, name: '1d20' });
    expect(standardRollOf({ defaultRoll: '2d12', crit: 'none' })?.name).toBe('2d12');
    // No rules, mixed dice, a die the tray has not, too many.
    for (const defaultRoll of ['1d12 + 1d10', '1d7', '0d6', '40d6', '']) expect(standardRollOf({ defaultRoll, crit: 'none' })).toBeNull();
    expect(standardRollOf(null)).toBeNull();
  });

  it('rolls it with the modifier and a side, without a die picked', () => {
    const tray = new DiceTray();
    expect(tray.roll()).toBeNull();
    tray.setStandard(standardRollOf(duality));
    expect(tray.formula()).toBe('2d12');
    expect(tray.isEmpty()).toBe(true);
    expect(tray.canChooseSide()).toBe(true);
    tray.step(2);
    tray.chooseSide('advantage');
    expect(tray.formula()).toBe('2d12 + 2');
    expect(tray.roll()).toEqual({ dice: { d12: 2 }, modifier: 2, advantage: 'advantage' });
  });

  it('gives way to the dice picked, and comes back when they are taken out', () => {
    const tray = new DiceTray();
    tray.setStandard(standardRollOf(duality));
    tray.add(8);
    expect(tray.standardRoll).toBeNull();
    expect(tray.formula()).toBe('1d8');
    expect(tray.roll()).toEqual({ dice: { d8: 1 }, modifier: 0 });
    tray.remove(8);
    expect(tray.standardRoll?.name).toBe('Hope & Fear');
    expect(tray.formula()).toBe('2d12');
  });
});
