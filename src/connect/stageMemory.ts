/** What the stage remembers (`Stage.useMemory`), as far as a settings file holds it well-formed. */
import { weatherOf } from '../app/online/scene/weather';
import type { PictureLook, StageMemory } from '../app/online/stage';

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export function readStageMemory(value: unknown): StageMemory {
  if (!isObject(value)) return { looks: {}, cards: [] };
  const looks = Object.entries(isObject(value.looks) ? value.looks : {}).flatMap(([path, look]): Array<[string, PictureLook]> => {
    if (!isObject(look) || typeof look.title !== 'string') return [];
    const weather = weatherOf(look.weather);
    return [[path, { title: look.title, ...(typeof look.mood === 'string' ? { mood: look.mood } : {}), ...(weather ? { weather } : {}) }]];
  });
  return { looks: Object.fromEntries(looks), cards: Array.isArray(value.cards) ? value.cards.filter((card): card is string => typeof card === 'string') : [] };
}
