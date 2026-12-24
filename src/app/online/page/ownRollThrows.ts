/**
 * The join page's own rolls, and the GM's that players are shown (`gm`): each (live) is thrown as Atlas's 3D dice, the subtracted
 * die of a disadvantage among them, unless the player chose result cards, the roll's dice cannot all be shown (more than 20, dice
 * the log did not list, a die with no body) or the browser has no WebGL; then the dice log's toast
 * shows it, the page's result card. The dice and three.js come in their own chunk, loaded on the
 * first throw (`load`); if it fails to arrive (offline, a page left open across an update) the
 * toast shows the roll and the next roll tries again. Shared with the web page; imports no three.js.
 */
import type { DiceLook } from '../diceLook';
import { diceSceneToShow, throwStyle, type DiceDisplay, type DiceScene, type ThrowStyle } from '@atlas-vtt/shared/diceDisplay';
import type { DiceRollResult } from '@atlas-vtt/shared/rules';
import { diceLogResult } from '../obsidian/onlineDice';
import type { DiceLogEntry } from '../tools/toolMessages';

/** What the lazy chunk offers (`online-client/dice3d/diceThrows.mts`). */
export interface DiceThrowModule {
  /** False when there is no WebGL: nothing was thrown. */
  throwRoll(container: HTMLElement, roll: { result: DiceRollResult; scene: DiceScene; style: ThrowStyle; reduced: boolean; title?: string; landed?: () => void }): boolean;
}

/** The die an advantage or a disadvantage brings, and one that is left out, told from the others by their colour. */
const SIDE_TINTS = { advantage: '#3c9a5f', disadvantage: '#b23a48', dropped: '#7d828a' } as const;

/**
 * The stage a roll is thrown on. Atlas shows a card for any roll with a subtracted die; here a disadvantage's d6 lands
 * beside the others, and the line under the total says that it was taken off. A die rolled again is thrown as it lies
 * now. Null for a roll no stage can show.
 */
function sceneOf(entry: DiceLogEntry, result: DiceRollResult, display: DiceDisplay, look: DiceLook): DiceScene | null {
  const named = result.rolls.some((die) => die.colorName);
  const rolls = result.rolls.flatMap((die, at) => {
    const { dropped, rerolled } = entry.dice[at]!;
    // A die an explosion subtracts stays marked: Atlas stages that one itself.
    if (rerolled || die.exploded) return rerolled ? [] : [die];
    const { negative, ...plain } = die;
    const side = dropped ? 'dropped' : negative ? 'disadvantage' : named && !die.colorName ? entry.advantage : undefined;
    const color = die.color ?? (side ? SIDE_TINTS[side] : look.other);
    return [color !== undefined && !die.color ? { ...plain, color } : plain];
  });
  return diceSceneToShow({ ...result, rolls }, display);
}

/** What stands over the dice: what a player's own roll is for, and whose the GM's is. */
function titleOf(entry: DiceLogEntry): { title?: string } {
  const parts = [entry.mine ? undefined : entry.name, entry.ability].filter((part) => part !== undefined);
  return parts.length > 0 ? { title: parts.join(': ') } : {};
}

export interface OwnRollThrowsOptions {
  container: HTMLElement;
  display(): DiceDisplay;
  reducedMotion(): boolean;
  /** The colours of the player's dice. */
  look?(): DiceLook;
  load(): Promise<DiceThrowModule>;
  /** The roll shows as a result card after all. */
  fallback(entry: DiceLogEntry): void;
  /** The thrown dice lie still and show their result. */
  landed?(entry: DiceLogEntry): void;
}

export class OwnRollThrows {
  private loading: Promise<DiceThrowModule> | null = null;
  private noWebGl = false;

  constructor(private readonly options: OwnRollThrowsOptions) {}

  /** True when the roll is thrown (or on its way to be), so no toast shows it. */
  handle(entry: DiceLogEntry): boolean {
    const display = this.options.display();
    if (display === 'card' || this.noWebGl || entry.unlisted) return false;
    const all = diceLogResult(entry);
    // The GM's dice are not in the player's colours.
    const scene = sceneOf(entry, all, display, entry.mine ? this.options.look?.() ?? {} : {});
    if (!scene) return false;
    // The line under the total adds up what counts: neither a die left out nor what one showed before it was rolled again.
    const result = { ...all, rolls: all.rolls.filter((_, at) => !entry.dice[at]!.dropped && !entry.dice[at]!.rerolled) };
    const roll = { result, scene, style: throwStyle(display), reduced: this.options.reducedMotion(), ...titleOf(entry), landed: () => this.options.landed?.(entry) };
    this.loading ??= this.options.load();
    this.loading.then((dice) => {
      if (dice.throwRoll(this.options.container, roll)) return;
      this.noWebGl = true;
      this.options.fallback(entry);
    }).catch(() => {
      this.loading = null;
      this.options.fallback(entry);
    });
    return true;
  }
}
