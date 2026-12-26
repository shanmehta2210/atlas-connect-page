/**
 * What the GM lays over the map (`stage.ts`) as players get it, and how often each token was hit.
 *
 * The heroes' portraits stand under the picture, wherever their tokens are on the map: in the dark, in the fog or beside
 * it, a hero is at the place the GM tells of. Only a token the GM hid has none. The curtain takes the picture away as it
 * does the map; an entrance the GM asked for by hand plays over it, since a foe is best unveiled from the dark.
 */
import type { ResourceDefinition, ResourceHolder } from '@atlas-vtt/api-types';
import type { StageEntrance, StagePicture } from '../stage';
import type { AssetIds } from './sceneContracts';
import { SCENE_LIMITS, SCENE_RANGES } from './sceneLimits';
import type { PlayerPortrait, PlayerStage } from './sceneTypes';

export interface GivenStage {
  picture: StagePicture | null;
  entrance: StageEntrance | null;
  /** Whether a token is one of the players' heroes; without it no portrait stands under a picture. */
  isHero?: (tokenId: string) => boolean;
}

const RING = /^#[0-9a-f]{6}$/i;

/** `portraits` makes those of the heroes, and is asked only while there is a picture. */
export function projectStage(given: GivenStage, portraits: (isHero: (tokenId: string) => boolean) => PlayerPortrait[], assets: Pick<AssetIds, 'idFor'>, curtained: boolean): PlayerStage | null {
  const picture = curtained ? null : given.picture;
  const { entrance, isHero } = given;
  if (!picture && !entrance) return null;
  return {
    picture: picture ? {
      asset: assets.idFor(picture.path), title: picture.title.slice(0, SCENE_LIMITS.stageText),
      heroes: isHero ? portraits(isHero).slice(0, SCENE_LIMITS.stageHeroes) : [],
    } : null,
    entrance: entrance ? {
      id: entrance.id, asset: assets.idFor(entrance.path), name: entrance.name.slice(0, SCENE_LIMITS.stageText), line: entrance.line.slice(0, SCENE_LIMITS.stageText),
      ring: entrance.ring === null ? null : RING.test(entrance.ring) ? entrance.ring : '#ffffff',
    } : null,
  };
}

/** What a token had left of what defeats it when a scene was last worked out, and how often it lost some since. */
export interface HitRecord { left: number; most: number; times: number }

/**
 * How often `token` lost some of what defeats it (its hit points) while this scene's players had it: a page shows a jolt
 * each time the number grows. It tells that the token was hit, never how hard or what it has left, so it goes out whether
 * players see the resource or not. A maximum that changed (another stat block, a level) is no hit.
 */
export function countHits(records: Map<string, HitRecord>, id: string, token: ResourceHolder, definitions: readonly ResourceDefinition[]): number {
  const definition = definitions.find((each) => each.defeatedWhenSpent === true && each.direction !== 'static' && token.resources?.[each.key] !== undefined);
  const value = definition ? token.resources?.[definition.key] : undefined;
  if (!definition || !value || !Number.isFinite(value.current) || !Number.isFinite(value.max)) return records.get(id)?.times ?? 0;
  const left = definition.direction === 'drains' ? value.current : value.max - value.current;
  const before = records.get(id);
  const times = (before?.times ?? 0) + (before && before.most === value.max && left < before.left ? 1 : 0);
  if (!before || before.left !== left || before.most !== value.max) records.set(id, { left, most: value.max, times });
  return Math.min(times, SCENE_RANGES.hits[1]);
}
