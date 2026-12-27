/**
 * What the GM lays over the map (`stage.ts`) as players get it, and how often each token was hit.
 *
 * The heroes' portraits stand under the picture, wherever their tokens are on the map: in the dark, in the fog or beside
 * it, a hero is at the place the GM tells of. Only a token the GM hid has none. The curtain takes the picture away as it
 * does the map; an entrance the GM asked for by hand plays over it, since a foe is best unveiled from the dark, and so
 * do a title card and a hero's death move. Someone whose name players have not learnt goes out as "???".
 */
import type { ResourceDefinition, ResourceHolder } from '@atlas-vtt/api-types';
import type { StageCards, StageEntrance, StageFate, StagePerson, StagePicture } from '../stage';
import type { AssetIds } from './sceneContracts';
import { SCENE_LIMITS, SCENE_RANGES } from './sceneLimits';
import type { PlayerPortrait, PlayerStage } from './sceneTypes';
import { weatherOf } from './weather';

export interface GivenStage {
  picture: StagePicture | null;
  entrance: StageEntrance | null;
  people?: readonly StagePerson[];
  cards?: StageCards | null;
  fate?: StageFate | null;
}

export const UNKNOWN_NAME = '???';
const RING = /^#[0-9a-f]{6}$/i;

/** `portraits` makes those of the heroes, and is asked only while there is a picture. */
export function projectStage(given: GivenStage, portraits: () => PlayerPortrait[], assets: Pick<AssetIds, 'idFor'>, curtained: boolean): PlayerStage | null {
  const picture = curtained ? null : given.picture;
  const { entrance, cards, fate, people = [] } = given;
  if (!picture && !entrance && !cards && !fate) return null;
  const text = (words: string): string => words.slice(0, SCENE_LIMITS.stageText);
  const ringOf = (ring: string | null): string | null => (ring === null ? null : RING.test(ring) ? ring : '#ffffff');
  const weather = picture?.weather ? weatherOf(picture.weather) : null;
  return {
    picture: picture ? {
      asset: assets.idFor(picture.path), title: text(picture.title),
      heroes: portraits().slice(0, SCENE_LIMITS.stageHeroes),
      ...(people.length > 0 ? { people: people.slice(0, SCENE_LIMITS.stagePeople).map(({ id, path, name, ring, known }) => ({ id, image: assets.idFor(path), name: known ? text(name) : UNKNOWN_NAME, ring: ringOf(ring) })) } : {}),
      ...(weather ? { weather } : {}),
    } : null,
    entrance: entrance ? {
      id: entrance.id, asset: assets.idFor(entrance.path), name: text(entrance.name), line: text(entrance.line), ring: ringOf(entrance.ring),
      ...(entrance.after ? { after: Math.round(Math.min(entrance.after, SCENE_RANGES.stageWait[1])) } : {}),
    } : null,
    ...(cards ? { cards: { id: cards.id, screens: cards.screens, ...(cards.stays ? { stays: true as const } : {}) } } : {}),
    ...(fate ? { fate: {
      id: fate.id, name: text(fate.name), image: fate.path === null ? null : assets.idFor(fate.path), ring: ringOf(fate.ring), move: fate.move,
      ...(fate.hope === undefined ? {} : { hope: fate.hope }), ...(fate.fear === undefined ? {} : { fear: fate.fear }),
    } } : {}),
  };
}

/** What a token had left of what defeats it when a scene was last worked out, and how often it lost some since. */
export interface HitRecord { left: number; most: number; times: number }

/** Where a hero's Hit Points are kept on their token: a field of their sheet, which the collection need not know. */
export interface WoundTrack { key: string; max: number; counts: 'up' | 'down' }

/**
 * How often `token` lost some of what defeats it (its hit points) while this scene's players had it: a page shows a jolt
 * each time the number grows. It tells that the token was hit, never how hard or what it has left, so it goes out whether
 * players see the resource or not. A maximum that changed (another stat block, a level) is no hit. A hero is hit where
 * their sheet marks it (`wounds`): the collection's own HP is a monster's, and their token may have none.
 */
export function countHits(records: Map<string, HitRecord>, id: string, token: ResourceHolder, definitions: readonly ResourceDefinition[], wounds: WoundTrack | null = null): number {
  const definition = wounds ? undefined : definitions.find((each) => each.defeatedWhenSpent === true && each.direction !== 'static' && token.resources?.[each.key] !== undefined);
  const key = wounds?.key ?? definition?.key;
  // A sheet nobody marked anything on yet has no value: all of it is left.
  const value = key === undefined ? undefined : token.resources?.[key] ?? (wounds ? { current: wounds.counts === 'down' ? wounds.max : 0, max: wounds.max } : undefined);
  if (!value || !Number.isFinite(value.current) || !Number.isFinite(value.max)) return records.get(id)?.times ?? 0;
  const drains = wounds ? wounds.counts === 'down' : definition?.direction === 'drains';
  const left = drains ? value.current : value.max - value.current;
  const before = records.get(id);
  const times = (before?.times ?? 0) + (before && before.most === value.max && left < before.left ? 1 : 0);
  if (!before || before.left !== left || before.most !== value.max) records.set(id, { left, most: value.max, times });
  return Math.min(times, SCENE_RANGES.hits[1]);
}
