/**
 * The numbers heroes keep beside their abilities (`CardKeep`: Strange Patterns' own, the size of a Combo Die), by the
 * hero's note. They outlast a session, so Connect keeps them in its settings file (`ConnectSettingsStore`), where Atlas,
 * which knows no such number, does not touch them.
 */
export interface HeroNumbers {
  of(hero: string): Readonly<Record<string, number>>;
  set(hero: string, id: string, value: number): void;
}

/** The numbers of every hero, as they are stored. */
export type StoredNumbers = Record<string, Record<string, number>>;

/** Most heroes with numbers: past it the ones set longest ago are forgotten. */
const MOST_HEROES = 200;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** What a settings file holds of them, as far as it is well-formed. */
export function readNumbers(value: unknown): StoredNumbers {
  if (!isObject(value)) return {};
  const heroes = Object.entries(value).map(([hero, numbers]) => [
    hero, Object.fromEntries(Object.entries(isObject(numbers) ? numbers : {}).filter((entry): entry is [string, number] => Number.isSafeInteger(entry[1]))),
  ] as const);
  return Object.fromEntries(heroes.filter(([, numbers]) => Object.keys(numbers).length > 0));
}

/** The numbers with one of a hero's set. */
export function withNumber(numbers: StoredNumbers, hero: string, id: string, value: number): StoredNumbers {
  const { [hero]: before, ...others } = numbers;
  const kept = Object.entries(others).slice(-(MOST_HEROES - 1));
  return { ...Object.fromEntries(kept), [hero]: { ...before, [id]: value } };
}

/** Kept while Obsidian runs, where there is no settings file for them. */
export function heroNumbers(start: StoredNumbers = {}, onChange: (numbers: StoredNumbers) => void = () => undefined): HeroNumbers {
  let numbers = start;
  return {
    of: (hero) => (Object.hasOwn(numbers, hero) ? numbers[hero]! : {}),
    set: (hero, id, value) => {
      numbers = withNumber(numbers, hero, id, value);
      onChange(numbers);
    },
  };
}
