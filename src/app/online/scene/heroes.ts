/** Whose tokens are the heroes: those a player controls, and those Atlas knows as players' characters. */
import type { SceneSnapshot } from '@atlas-vtt/api-types';
import type { ProjectedMovement } from './projectForPlayers';

export function heroesOf(snapshot: SceneSnapshot, controlled: (tokenId: string) => boolean, known: ProjectedMovement | null): (tokenId: string) => boolean {
  return (tokenId) => controlled(tokenId) || known?.isPlayers?.(snapshot.objects.tokens[tokenId]) === true;
}
