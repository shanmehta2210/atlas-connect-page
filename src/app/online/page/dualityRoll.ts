/**
 * Daggerheart's duality roll, as the page reads it: two d12, one named Hope and one named Fear in the GM's dice set.
 * The higher one says what the roll came with, and two alike are a critical success. Any other roll has no outcome.
 * Shared with the web page; imports only types.
 */
import type { DiceLogEntry, OfferedDiceRules } from '../tools/toolMessages';

export type DualityOutcome = 'hope' | 'fear' | 'critical';

/** What the result says beside its total. */
export const DUALITY_TEXT: Readonly<Record<DualityOutcome, string>> = { hope: 'with Hope', fear: 'with Fear', critical: 'Critical success' };

/** The name of the game's own roll where it is the duality roll: 2d12 on which doubles are critical. */
export const DUALITY_ROLL_NAME = 'Hope & Fear';

type NamedDie = Pick<DiceLogEntry['dice'][number], 'die' | 'value' | 'colorName' | 'dropped' | 'rerolled' | 'negative' | 'exploded'>;

/** The one die of the roll that counts and carries `name`; null when none or several do. */
function dieNamed(dice: readonly NamedDie[], name: string): NamedDie | null {
  const found = dice.filter((die) => die.colorName?.trim().toLowerCase() === name && !die.dropped && !die.rerolled && !die.negative && !die.exploded);
  return found.length === 1 ? found[0]! : null;
}

export function dualityOutcome(dice: readonly NamedDie[]): DualityOutcome | null {
  const hope = dieNamed(dice, 'hope');
  const fear = dieNamed(dice, 'fear');
  if (!hope || !fear || hope.die !== fear.die) return null;
  if (hope.value === fear.value) return 'critical';
  return hope.value > fear.value ? 'hope' : 'fear';
}

/** Whether the GM's dice rules are the duality roll's. */
export function isDualityRules(rules: Pick<OfferedDiceRules, 'defaultRoll' | 'crit'>): boolean {
  return /^2d12$/i.test(rules.defaultRoll.trim()) && rules.crit === 'doubles';
}
