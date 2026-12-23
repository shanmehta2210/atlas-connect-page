/**
 * The values a stock Atlas keeps on a token while it is played (`resources`: Hit Points, Hope), as Connect changes them
 * for its player: through the store's own `updateToken`, so the GM's sheet and bars show them at once and Atlas has the
 * change as one undo step. A map the view does not hold (or is still reading) is not written at all.
 */

/** A stock Atlas map view, as far as its tokens' values go. */
export interface ValueStoreView {
  readonly atlasStore: { getState(): unknown };
}

export interface KeptValue {
  current: number;
  max: number;
}

export interface StockValues {
  /** Whether the view `viewId` holds `mapPath` now, with this token on it. */
  holds(viewId: string, mapPath: string, tokenId: string): boolean;
  /** Sets values of a token of `mapPath` by the names the token keeps them under, its others as they are; false where the view does not hold it. */
  write(viewId: string, mapPath: string, tokenId: string, values: Readonly<Record<string, KeptValue>>): boolean;
}

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

export function stockValuesApi(deps: { view(viewId: string): ValueStoreView | null }): StockValues {
  /** The store and the token, where it can be written. */
  const held = (viewId: string, mapPath: string, tokenId: string): { state: Rec; token: Rec } | null => {
    const state = deps.view(viewId)?.atlasStore.getState();
    if (!isRec(state) || state.mapPath !== mapPath || state.mapLoaded === false || state.isMapLoading === true || typeof state.updateToken !== 'function') return null;
    const tokens = isRec(state.objects) ? state.objects.tokens : undefined;
    const token = isRec(tokens) && Object.hasOwn(tokens, tokenId) ? tokens[tokenId] : undefined;
    return isRec(token) && token.kind === 'character' ? { state, token } : null;
  };
  return {
    holds: (viewId, mapPath, tokenId) => held(viewId, mapPath, tokenId) !== null,
    write: (viewId, mapPath, tokenId, values) => {
      const found = held(viewId, mapPath, tokenId);
      if (!found) return false;
      const kept = isRec(found.token.resources) ? found.token.resources : {};
      const resources: Rec = { ...kept };
      let changed = false;
      for (const [key, { current, max }] of Object.entries(values)) {
        const before = isRec(kept[key]) ? kept[key] : {};
        if (before.current === current && before.max === max) continue;
        resources[key] = { ...before, current, max };
        changed = true;
      }
      if (changed) (found.state.updateToken as (id: string, changes: Rec) => void)(tokenId, { resources });
      return true;
    },
  };
}
