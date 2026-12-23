/**
 * The doors of a stock Atlas's walls (`objects.walls`), as Connect opens and closes them for players: through the store's
 * own `toggleDoor`, so Atlas works out the light and sight anew and has it as one undo step. A secret door is none of
 * these, a locked one stays shut, and a map the view does not hold (or is still reading) is not written at all.
 */
import { doorWall } from '../app/online/scene/projectDoors';

/** A stock Atlas map view, as far as its doors go. */
export interface DoorStoreView {
  readonly atlasStore: { getState(): unknown };
}

export interface StockDoors {
  /** Opens or closes a door of `mapPath` in the view `viewId`; `no` where that map has no such door. */
  set(viewId: string, mapPath: string, doorId: string, open: boolean): 'done' | 'locked' | 'not-held' | 'no';
}

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

export function stockDoorsApi(deps: { view(viewId: string): DoorStoreView | null }): StockDoors {
  return {
    set: (viewId, mapPath, doorId, open) => {
      const view = deps.view(viewId);
      if (!view) return 'not-held';
      const state = view.atlasStore.getState();
      if (!isRec(state) || state.mapPath !== mapPath || state.mapLoaded === false || state.isMapLoading === true) return 'not-held';
      const door = doorWall(state.objects, doorId);
      if (!door || typeof state.toggleDoor !== 'function') return 'no';
      if (door.open === open) return 'done';
      if (door.locked) return 'locked';
      (state.toggleDoor as (id: string) => void)(doorId);
      return 'done';
    },
  };
}
