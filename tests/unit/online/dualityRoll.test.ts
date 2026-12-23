import { describe, expect, it } from 'vitest';
import { DiceToastView } from '../../../online-client/diceToastView.mts';
import { dualityOutcome, isDualityRules } from '../../../src/app/online/page/dualityRoll';
import type { DiceLogEntry } from '../../../src/app/online/tools/toolMessages';

const die = (colorName: string, value: number, extra: object = {}): DiceLogEntry['dice'][number] => ({ die: 'd12', value, colorName, ...extra });

describe('what a duality roll came with', () => {
  it('is the higher of the two dice named Hope and Fear, and a critical success when they match', () => {
    expect(dualityOutcome([die('Hope', 9), die('Fear', 4)])).toBe('hope');
    expect(dualityOutcome([die('Hope', 2), die('Fear', 4)])).toBe('fear');
    expect(dualityOutcome([die('Fear', 1), die(' hope ', 1)])).toBe('critical');
    // An advantage die beside them changes nothing.
    expect(dualityOutcome([die('Hope', 2), die('Fear', 4), { die: 'd6', value: 6 }])).toBe('fear');
  });

  it('is nothing for any other roll', () => {
    expect(dualityOutcome([])).toBeNull();
    expect(dualityOutcome([{ die: 'd12', value: 3 }, { die: 'd12', value: 5 }])).toBeNull();
    expect(dualityOutcome([die('Hope', 3)])).toBeNull();
    expect(dualityOutcome([die('Hope', 3), die('Hope', 4), die('Fear', 5)])).toBeNull();
    expect(dualityOutcome([die('Hope', 3), die('Fear', 5, { die: 'd10' })])).toBeNull();
    // A die thrown away does not count; its replacement does.
    expect(dualityOutcome([die('Hope', 1, { rerolled: true }), die('Hope', 8), die('Fear', 5)])).toBe('hope');
  });

  it("knows the GM's rules for it: 2d12 on which doubles are critical", () => {
    expect(isDualityRules({ defaultRoll: '2d12', crit: 'doubles' })).toBe(true);
    expect(isDualityRules({ defaultRoll: '2d12', crit: 'natural' })).toBe(false);
    expect(isDualityRules({ defaultRoll: '1d12', crit: 'doubles' })).toBe(false);
  });

  it("shows on another player's result card", () => {
    document.body.innerHTML = '<div id="toast"></div>';
    const cards = new DiceToastView(document.getElementById('toast')!);
    cards.show({ id: 'r1', at: 0, name: 'Anna', formula: '2d12', modifier: 0, total: 14, dice: [die('Hope', 9), die('Fear', 5)] } as DiceLogEntry);
    expect(document.querySelector('.dice-card .duality-outcome.is-hope')?.textContent).toBe('with Hope');
    cards.show({ id: 'r2', at: 1, name: 'Anna', formula: '1d20', modifier: 0, total: 14, dice: [{ die: 'd20', value: 14 }] } as DiceLogEntry);
    expect(document.querySelectorAll('.duality-outcome')).toHaveLength(1);
    cards.dispose();
  });
});
