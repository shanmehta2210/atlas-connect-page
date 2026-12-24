import { describe, expect, it } from 'vitest';
import type { AnyWidget, SceneSnapshot } from '@atlas-vtt/api-types';
import { atlasWidgets } from '../../../src/app/online/obsidian/convertPanels';
import type { PlayerViewRules } from '../../../src/app/online/scene/playerViewRules';
import { projectWidgets } from '../../../src/app/online/scene/projectPanels';
import { isPlayerSceneBody } from '../../../src/app/online/scene/sceneValidation';
import type { PlayerWidget } from '../../../src/app/online/scene/sceneTypes';

const base = { icon: 'flame', visible: true, visibleToPlayers: true, value: 0 } as const;
const project = (widgets: AnyWidget[], values: Record<string, number> = {}): PlayerWidget[] => projectWidgets({
  widgets: { settings: { widgets: Object.fromEntries(widgets.map((each) => [each.id, each])), globalVisible: true, position: 'top', scale: 1 }, values },
} as Pick<SceneSnapshot, 'widgets'>, { showWidgets: true } as PlayerViewRules);

const CLOCK: AnyWidget = { ...base, id: 'c', type: 'clock', label: 'Ritual', segments: 6, color: '#E0A030', order: 0 };
const COUNT: AnyWidget = { ...base, id: 'n', type: 'counter', label: 'Smell', max: 4, order: 1 };
const OPEN: AnyWidget = { ...base, id: 'o', type: 'counter', label: 'Fear', color: 'url(https://example.com/x)', order: 2 };
const TIMER: AnyWidget = { ...base, id: 't', type: 'timer', label: 'Torch', value: 90, duration: 300, direction: 'down', order: 3 };

describe('counters as players receive them', () => {
  it('tells where each ends and the GM\'s colour, and no colour that is not one', () => {
    expect(project([CLOCK, COUNT, OPEN, TIMER], { c: 2, n: 3 })).toEqual([
      { id: 'c', type: 'clock', label: 'Ritual', icon: 'flame', value: 2, most: 6, color: '#E0A030' },
      { id: 'n', type: 'counter', label: 'Smell', icon: 'flame', value: 3, most: 4 },
      { id: 'o', type: 'counter', label: 'Fear', icon: 'flame', value: 0 },
      { id: 't', type: 'timer', label: 'Torch', icon: 'flame', value: 90, most: 300 },
    ]);
  });

  it('is read by a player\'s page with and without them, and never with something else in their place', () => {
    const scene = {
      sceneId: 's', map: { asset: null, width: 10, height: 10, cellSize: 70 }, grid: null, initiative: null, tokens: {}, texts: {},
      measurement: { mode: 'metric', unitType: 'feet', unitDistance: 5, diagonalRule: 'equidistant', rangeBands: [], snapToGrid: true },
    };
    const reads = (fields: object): boolean => isPlayerSceneBody({ ...scene, widgets: [{ id: 'c', type: 'clock', label: 'Ritual', icon: 'flame', value: 2, ...fields }] });
    expect([reads({}), reads({ most: 6, color: '#e0a030' })]).toEqual([true, true]);
    expect([reads({ most: 0 }), reads({ most: '6' }), reads({ color: 'red' })]).toEqual([false, false, false]);
  });

  it('gives a player in Obsidian Atlas\'s own clock, counter and timer', () => {
    const { widgetSettings, widgetValues } = atlasWidgets(project([CLOCK, COUNT, TIMER], { c: 2, n: 3 }));
    expect(widgetSettings.widgets.c).toMatchObject({ type: 'clock', segments: 6, color: '#E0A030' });
    expect(widgetSettings.widgets.n).toMatchObject({ type: 'counter', max: 4 });
    expect(widgetSettings.widgets.t).toMatchObject({ type: 'timer', value: 90, duration: 300 });
    expect(widgetValues).toEqual({ c: 2, n: 3 });
  });
});
