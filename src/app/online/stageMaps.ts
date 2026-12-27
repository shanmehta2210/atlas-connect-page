/** A picture lies over the map it was shown on: once the GM presents another map, players see that map. */
import type { PresentedSceneSource } from './atlas/presentedSource';
import type { Stage, StageSource } from './stage';

export type StageOfSession = StageSource & Pick<Stage, 'showPicture' | 'tellFate'>;

/** Takes the picture away when another map is presented; returns the stop. */
export function endPictureOnNextMap(presented: Pick<PresentedSceneSource, 'current' | 'subscribe'>, stage: StageOfSession): () => void {
  const mapNow = (): string | null => {
    const info = presented.current()?.info;
    return info ? JSON.stringify([info.viewId, info.tabId, info.mapPath]) : null;
  };
  let map = mapNow();
  const look = (): void => {
    const next = mapNow();
    if (next === null || next === map) return;
    map = next;
    stage.showPicture(null);
  };
  return presented.subscribe({ presented: look, held: look });
}
