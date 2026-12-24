/**
 * The colours a player gives their dice: their Hope and Fear Dice, and all others. Kept on the player's device and told
 * to the GM's Connect (`dice-look`), which rolls their Hope and Fear Dice in them: so the GM's table throws them that
 * way, and every log marks them so. The others are the player's own to see, as Atlas has no colour for them. Pure.
 */
export interface DiceLook {
  hope?: string;
  fear?: string;
  other?: string;
}
export type LookedDie = keyof DiceLook;
export const LOOKED_DICE: readonly LookedDie[] = ['hope', 'fear', 'other'];

const COLOR = /^#[0-9a-f]{6}$/;
export const isDieColor = (value: unknown): value is string => typeof value === 'string' && COLOR.test(value);

/** The look `value` says, without anything that is none; null for no object at all. */
export function readDiceLook(value: unknown): DiceLook | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const given = value as Record<string, unknown>;
  return Object.fromEntries(LOOKED_DICE.flatMap((die) => (isDieColor(given[die]) ? [[die, given[die]]] : [])));
}

export const isDiceLook = (value: unknown): value is DiceLook => typeof value === 'object' && value !== null && !Array.isArray(value)
  && Object.entries(value).every(([die, color]) => (LOOKED_DICE as readonly string[]).includes(die) && isDieColor(color));

/** The colour of a die by its name ("Hope", "Fear"); undefined where the look has none for it. */
export function lookOf(look: DiceLook | null | undefined, name: string | undefined): string | undefined {
  const die = name?.trim().toLowerCase();
  return die === 'hope' || die === 'fear' ? look?.[die] : undefined;
}

/** `dice` with those the look has a colour for in it; the same list where it has none. */
export function inLook<D extends { colorName?: string; color?: string }>(dice: readonly D[], look: DiceLook | null | undefined): D[] {
  return dice.map((die) => {
    const color = lookOf(look, die.colorName);
    return color === undefined || color === die.color ? die : { ...die, color };
  });
}
