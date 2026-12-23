import { describe, expect, it, vi } from 'vitest';
import { stockFearApi } from '../../../src/connect/stockFear';

type Widget = { id: string; type?: string; label?: string; scope?: string; value?: number; max?: number; visible?: boolean };

function atlas(widgets: Widget[], more: Record<string, unknown> = {}) {
  const values: Record<string, number> = {};
  const setWidgetValue = vi.fn((id: string, value: number) => { values[id] = value; });
  const state = {
    mapPath: 'a.atlasmap', mapLoaded: true, isMapLoading: false, widgetValues: values, setWidgetValue,
    widgetSettings: { globalVisible: true, widgets: Object.fromEntries(widgets.map((widget) => [widget.id, { type: 'counter', label: 'Fear', visible: true, value: 0, ...widget }])), ...(more.settings as object | undefined) },
    ...more,
  };
  const view = vi.fn((_viewId: string | null) => ({ atlasStore: { getState: (): unknown => state } }));
  return { fear: stockFearApi({ view }), values, setWidgetValue, view };
}

describe("the GM's Fear on a stock Atlas's counter", () => {
  it('goes up by one each time, from what the counter shows', () => {
    const t = atlas([{ id: 'smell', label: 'Putrid Smell' }, { id: 'f', label: ' fear ', value: 3 }]);
    expect([t.fear.raise('v1'), t.fear.raise('v1')]).toEqual([true, true]);
    expect(t.setWidgetValue.mock.calls).toEqual([['f', 4], ['f', 5]]);
    expect(t.view).toHaveBeenCalledWith('v1');
  });

  it('holds no more than twelve, or than the counter itself does', () => {
    const t = atlas([{ id: 'f', value: 11 }]);
    expect([t.fear.raise(null), t.fear.raise(null), t.values.f]).toEqual([true, false, 12]);
    const own = atlas([{ id: 'f', value: 12, max: 20 }]);
    expect([own.fear.raise(null), own.values.f]).toEqual([true, 13]);
    const few = atlas([{ id: 'f', value: 6, max: 6 }]);
    expect(few.fear.raise(null)).toBe(false);
  });

  it("raises the counter all maps of the collection share, before a map's own", () => {
    const t = atlas([{ id: 'own', scope: 'scene' }, { id: 'shared', scope: 'collection' }]);
    t.fear.raise('v1');
    expect(t.values).toEqual({ shared: 1 });
  });

  it('leaves alone what is no counter of Fear, or is switched off here', () => {
    expect(atlas([{ id: 'smell', label: 'Putrid Smell' }, { id: 'clock', type: 'clock' }, { id: 'timer', type: 'timer' }]).fear.raise('v1')).toBe(false);
    expect(atlas([{ id: 'f' }], { settings: { offWidgets: ['f'] } }).fear.raise('v1')).toBe(false);
    expect(atlas([{ id: 'f', visible: false }]).fear.raise('v1')).toBe(false);
  });

  it('writes no map that is still being read, and none where there is none', () => {
    for (const more of [{ mapLoaded: false }, { isMapLoading: true }, { setWidgetValue: undefined }, { widgetSettings: undefined }]) {
      const t = atlas([{ id: 'f' }], more);
      expect([t.fear.raise('v1'), t.values]).toEqual([false, {}]);
    }
    expect(stockFearApi({ view: () => null }).raise('v1')).toBe(false);
  });
});
