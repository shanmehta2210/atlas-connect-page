import { describe, expect, it } from 'vitest';
import { WEATHER_KINDS, weatherVelocities } from '../../../packages/atlas-shared/src/index';
import { BOARD_WEATHER_KINDS } from '../../../src/app/online/scene/boardTypes';
import { weatherOf } from '../../../src/app/online/scene/weather';
import { WEATHER_NAMES } from '../../../src/app/online/ui/onlineCopy';
import { isAtlasWeather, isKnownWeather, OWN_WEATHER_DRIFTS, OWN_WEATHER_GLSL, velocitiesOf } from '../../../src/app/online/view/moreWeather';

describe('the kinds of weather beside Atlas\u2019s', () => {
  const own = BOARD_WEATHER_KINDS.filter((kind) => !isAtlasWeather(kind));

  it('come after Atlas\u2019s own, each with a look, a name and a drift for every layer', () => {
    expect(BOARD_WEATHER_KINDS.slice(0, WEATHER_KINDS.length)).toEqual(WEATHER_KINDS);
    expect(own).toEqual(['fireflies', 'leaves', 'ash', 'motes']);
    expect(Object.keys(OWN_WEATHER_GLSL)).toEqual(own);
    for (const kind of own) {
      expect(OWN_WEATHER_GLSL[kind]).toContain('vec4 weather(vec2 p, float px)');
      expect(OWN_WEATHER_DRIFTS[kind].classes).toHaveLength(4);
      expect(velocitiesOf({ kind, direction: 135, speed: 0.3, density: 0.5 })).toHaveLength(8);
    }
    expect(Object.keys(WEATHER_NAMES)).toEqual([...BOARD_WEATHER_KINDS]);
    expect([isKnownWeather('ash'), isKnownWeather('frogs')]).toEqual([true, false]);
  });

  it('blow with the wind, and Atlas\u2019s move as Atlas moves them', () => {
    const [x, y] = velocitiesOf({ kind: 'leaves', direction: 90, speed: 1, density: 0.5 });
    expect([x! > 1, Math.abs(y!) < 1e-9]).toEqual([true, true]);
    const rain = { kind: 'rain', direction: 200, speed: 0.6, density: 0.5 } as const;
    expect(velocitiesOf(rain)).toEqual(weatherVelocities(rain));
    expect(weatherOf({ kind: 'fireflies' })).toEqual({ kind: 'fireflies', direction: 135, speed: 0.3, density: 0.5 });
  });
});
