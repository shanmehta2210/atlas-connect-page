/**
 * The GM's Fear in a stock Atlas: the counter called "Fear" on the map they are on. A player's roll with Fear raises it
 * by one, as a click of the GM's on it does (`setWidgetValue`, one undo step). Players never change it themselves, and a
 * map that is still being read is not written.
 */
import type { CounterWidget, WidgetSettings } from '../app/types/widgetTypes';
import { readCounterValue } from '../app/utils/counterWidget';
import { isWidgetOn } from '../app/utils/widgetActivation';

/** A stock Atlas map view, as far as its counters go. */
export interface CounterStoreView {
  readonly atlasStore: { getState(): unknown };
}

export interface StockFear {
  /** Adds one to the GM's Fear on the map of the view `viewId`, or of the one they work in; false where no such counter takes it. */
  raise(viewId: string | null): boolean;
}

/** As much Fear as a GM can hold (Daggerheart), where the counter has no end of its own. */
const MOST_FEAR = 12;

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value);

const isFear = (widget: unknown): widget is CounterWidget => isRec(widget) && widget.type === 'counter'
  && typeof widget.id === 'string' && typeof widget.label === 'string' && widget.label.trim().toLowerCase() === 'fear';

/** The map's counter of Fear that is switched on: the one all maps of the collection share, before one of its own. */
function fearCounter(state: Rec): CounterWidget | null {
  const settings = state.widgetSettings;
  if (!isRec(settings) || !isRec(settings.widgets)) return null;
  const found = Object.values(settings.widgets).filter(isFear).filter((widget) => isWidgetOn(settings as Pick<WidgetSettings, 'offWidgets'>, widget));
  return found.find((widget) => widget.scope === 'collection') ?? found[0] ?? null;
}

export function stockFearApi(deps: { view(viewId: string | null): CounterStoreView | null }): StockFear {
  return {
    raise: (viewId) => {
      const state = deps.view(viewId)?.atlasStore.getState();
      if (!isRec(state) || state.mapLoaded === false || state.isMapLoading === true || typeof state.setWidgetValue !== 'function') return false;
      const counter = fearCounter(state);
      if (!counter) return false;
      const values = isRec(state.widgetValues) ? state.widgetValues as Record<string, number> : undefined;
      const now = readCounterValue({ widgetValues: values }, counter);
      if (now >= (counter.max ?? MOST_FEAR)) return false;
      (state.setWidgetValue as (id: string, value: number) => void)(counter.id, now + 1);
      return true;
    },
  };
}
