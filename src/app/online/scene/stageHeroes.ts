/** Whose portraits stand under the picture of a place: the tokens a player controls, and those Atlas knows as players' characters. */
import type { SceneSnapshot } from '@atlas-vtt/api-types';
import type { SceneProjectionOptions } from './sceneSources';

export function sideOfPlayers(snapshot: SceneSnapshot, options: Pick<SceneProjectionOptions, 'isHero' | 'movement'>): (tokenId: string) => boolean {
  // Asked for once there is a picture: every projection of a scene comes by here.
  let known: ReturnType<NonNullable<typeof options.movement>> | undefined;
  return (tokenId) => {
    if (options.isHero?.(tokenId) === true) return true;
    if (known === undefined) known = options.movement?.(snapshot.mapPath) ?? null;
    return known?.isPlayers?.(snapshot.objects.tokens[tokenId]) === true;
  };
}
