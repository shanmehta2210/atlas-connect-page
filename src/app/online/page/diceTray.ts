/**
 * The join page's dice tray, Atlas's tray (`DiceTray.tsx`) without React: seven dice to click, a
 * "−" under each die that holds any, a modifier of ±20 with steppers, the formula, Roll and Clear.
 * The pool, its formula and its limits are Atlas's own (`diceTrayPool.ts`); the page holds at most
 * the 20 dice the GM accepts. While no die is picked the tray rolls the game's own roll (the GM's dice rules: 1d20,
 * or Daggerheart's 2d12), so the roll made most needs no picking. Shared with the web page; the DOM is
 * `online-client/diceTrayView.mts`.
 */
import {
  addDie, clampModifier, MAX_PER_DIE, removeDie, TRAY_DICE, trayDiceCount, trayFormula, trayPoolByDie, type TrayDie, type TrayPool,
} from '@atlas-vtt/shared/rules';
import type { DiceSelection } from '@atlas-vtt/shared/rules';
import { traySelection } from '../obsidian/onlineDice';
import type { AdvantageSide } from '../../../../packages/atlas-host/src/sheets/sheets';
import { DICE_LIMITS, type OfferedDiceRules } from '../tools/toolMessages';
import { DUALITY_ROLL_NAME, isDualityRules } from './dualityRoll';

/** Atlas's tray copy. */
export const ROLL_LABEL = 'Roll';
export const CLEAR_LABEL = 'Clear';
export const MODIFIER_LABEL = 'Modifier';
export const EMPTY_TRAY_TEXT = 'The tray is empty.';
export const SIDE_LABEL = 'Roll with';
export const SIDE_NAMES: Readonly<Record<'normal' | AdvantageSide, string>> = { normal: 'Normal', advantage: 'Advantage', disadvantage: 'Disadvantage' };

export const addDieLabel = (sides: TrayDie, count: number): string => (count === 0 ? `Add a d${sides}` : `Add a d${sides}, ${count} in the tray`);
export const removeDieLabel = (sides: TrayDie): string => `Take one d${sides} back`;

/** The game's own roll: `count` dice of one kind, with the name the players know it by. */
export interface StandardRoll {
  die: TrayDie;
  count: number;
  name: string;
}

/** The game's own roll by the GM's dice rules; null without rules, or for a die the tray has not. */
export function standardRollOf(rules: OfferedDiceRules | null | undefined): StandardRoll | null {
  const match = rules ? /^(\d*)d(\d+)$/i.exec(rules.defaultRoll.trim()) : null;
  if (!rules || !match) return null;
  const count = match[1] === '' ? 1 : Number(match[1]);
  const die = TRAY_DICE.find((sides) => sides === Number(match[2]));
  if (die === undefined || count < 1 || count > Math.min(MAX_PER_DIE, DICE_LIMITS.dicePerRoll)) return null;
  return { die, count, name: isDualityRules(rules) ? DUALITY_ROLL_NAME : `${count}d${die}` };
}

export class DiceTray {
  private pool: TrayPool = {};
  private standard: StandardRoll | null = null;
  private bonus = 0;
  private chosen: AdvantageSide | null = null;

  get modifier(): number {
    return this.bonus;
  }

  count(sides: TrayDie): number {
    return this.pool[sides] ?? 0;
  }

  total(): number {
    return trayDiceCount(this.pool);
  }

  /** Whether one more die of this kind fits: Atlas's per-die limit, and the GM's 20 in all. */
  canAdd(sides: TrayDie): boolean {
    return this.count(sides) < MAX_PER_DIE && this.total() < DICE_LIMITS.dicePerRoll;
  }

  add(sides: TrayDie): boolean {
    if (!this.canAdd(sides)) return false;
    this.pool = addDie(this.pool, sides);
    return true;
  }

  remove(sides: TrayDie): boolean {
    const before = this.pool;
    this.pool = removeDie(this.pool, sides);
    return this.pool !== before;
  }

  /** The game's own roll, from the GM's dice rules (null: the tray rolls only what is picked). */
  setStandard(standard: StandardRoll | null): void {
    this.standard = standard;
  }

  /** The game's own roll while the tray rolls it: no die is picked. */
  get standardRoll(): StandardRoll | null {
    return this.total() === 0 ? this.standard : null;
  }

  /** The dice a roll takes: the ones picked, else the game's own. */
  private rolled(): TrayPool {
    const standard = this.standardRoll;
    return standard ? { [standard.die]: standard.count } : this.pool;
  }

  /**
   * Whether advantage or disadvantage applies: the roll is one d20 and nothing else, which a d20 system rolls twice and
   * keeps one of, or the two d12 of a duality roll, which take a d6 more. Any other roll rolls as it is.
   */
  canChooseSide(): boolean {
    const dice = this.rolled();
    const total = trayDiceCount(dice);
    return (total === 1 && dice[20] === 1) || (total === 2 && dice[12] === 2);
  }

  /** The side the roll goes with; null (normal) where none was chosen or none applies. */
  get side(): AdvantageSide | null {
    return this.canChooseSide() ? this.chosen : null;
  }

  /** Chooses the side (null: normal). A roll it does not apply to keeps none. */
  chooseSide(side: AdvantageSide | null): void {
    this.chosen = side;
  }

  /** Moves the modifier by `delta`, within Atlas's ±20. */
  step(delta: number): number {
    this.bonus = clampModifier(this.bonus + delta);
    return this.bonus;
  }

  /** Atlas's formula, `2d6 + 1d20 + 3`; empty without dice. */
  formula(): string {
    return trayFormula(this.rolled(), this.bonus);
  }

  /** Nothing to clear: no dice and no modifier. */
  isEmpty(): boolean {
    return this.total() === 0 && this.bonus === 0;
  }

  /** The roll to send; null without dice. */
  roll(): { dice: DiceSelection; modifier: number; advantage?: AdvantageSide } | null {
    const dice = traySelection(trayPoolByDie(this.rolled()));
    const { side } = this;
    return dice ? { dice, modifier: this.bonus, ...(side ? { advantage: side } : {}) } : null;
  }

  clear(): void {
    this.pool = {};
    this.bonus = 0;
    this.chosen = null;
  }
}
