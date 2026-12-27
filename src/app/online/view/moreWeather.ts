/**
 * Connect's own kinds of weather beside Atlas's: fireflies, falling leaves, drifting ash, and dust in the light. Each
 * is written as Atlas writes its own (a GLSL `vec4 weather(vec2 p, float px)` over what its kinds share, and the four
 * drifts its layers move by), so the same text draws them on the players' page and, patched in, in Atlas itself.
 * Shared with the web page.
 */
import { weatherVelocities, WEATHER_KINDS, windVector, type WeatherKind } from '../../../../packages/atlas-shared/src/index';
import { BOARD_WEATHER_KINDS, type BoardWeather, type BoardWeatherKind } from '../scene/boardTypes';

export type OwnWeatherKind = Exclude<BoardWeatherKind, WeatherKind>;
export const isAtlasWeather = (kind: BoardWeatherKind): kind is WeatherKind => (WEATHER_KINDS as readonly string[]).includes(kind);
export const isKnownWeather = (kind: string): kind is BoardWeatherKind => (BOARD_WEATHER_KINDS as readonly string[]).includes(kind);

/** Fireflies: a few sparks of green gold that wander where they are, light up slowly, and go dark for longer. */
export const FIREFLIES_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float count = 2.0 + min(uDetail, 1.0);
  float most = 0.08 + uDensity * 0.72;
  vec4 colour = vec4(0.0);
  for (int i = 0; i < 3; i++) {
    if (float(i) >= count) break;
    vec2 q;
    float j;
    float pxq;
    vec2 layer = ladderLayer(p, px, 47.0, count, 4.0, i, q, j, pxq);
    if (layer.x <= 0.0) continue;
    q = staggered(q, j);
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 61.0);
    if (h.w >= most) continue;
    vec2 life = lifeOf(300.0 + floor(h.z * 360.0), h.y);
    vec4 g = lifeHash(h, life.y);
    // It lights up over a second or two, glows a while, and is dark for the rest of its turn.
    float lit = smoothstep(0.0, 0.16, life.x) * (1.0 - smoothstep(0.3, 0.62, life.x));
    if (lit <= 0.0) continue;
    float a = cycles(260.0 + floor(h.x * 240.0)) + g.w;
    float b = cycles(700.0 + floor(g.z * 500.0)) + h.x;
    vec2 at = 0.5 + (g.xy - 0.5) * 0.36 + 0.13 * vec2(wave(a) + 0.35 * wave(b), wave(a * 1.0 + h.y) + 0.35 * wave(b + 0.3));
    vec2 f = q - cell;
    float d = length(f - at);
    float near = layer.y;
    float r = min(mix(1.2, 2.5, near) * (0.75 + 0.5 * g.z) * pxq, 0.05);
    float reach = min(r * 7.5, 0.24);
    float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    float core = 1.0 - smoothstep(r * 0.55, r * 1.35, d);
    float glow = exp(-2.6 * d * d / (reach * reach)) * smoothstep(0.0, 0.08, edge);
    float shine = lit * (0.9 + 0.1 * wave(b * 3.0)) * layer.x;
    vec3 light = vec3(1.0, 0.97, 0.56) * core * 1.25 + vec3(0.62, 0.84, 0.16) * glow * 0.62;
    colour = over(vec4(light, core * 0.85 + glow * 0.16) * shine, colour);
  }
  return colour;
}
`;

/** Falling leaves: they tumble and sway on the wind, broad when they lie flat to the eye and thin when they turn. */
export const LEAVES_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float count = 2.0 + min(uDetail, 1.0);
  float most = 0.08 + uDensity * 0.78;
  vec4 colour = vec4(0.0);
  for (int i = 0; i < 3; i++) {
    if (float(i) >= count) break;
    vec2 q;
    float j;
    float pxq;
    vec2 layer = ladderLayer(p, px, 60.0, count, 4.0, i, q, j, pxq);
    if (layer.x <= 0.0) continue;
    vec3 turns = eddyTurns(q, j);
    q = staggered(q + eddy(turns) * 0.55, j);
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 83.0);
    if (h.w >= most * mix(0.5, 1.35, lull(cell + 0.5, j))) continue;
    vec4 g = lifeHash(h, 3.0);
    // Half its length: a few pixels far off, a finger's breadth near by.
    float r = min(mix(5.6, 13.5, layer.y) * (0.75 + 0.55 * g.z) * pxq, 0.2);
    float room = 0.5 - r * 1.2;
    float a = cycles(620.0 + floor(h.x * 520.0)) + g.w;
    vec2 at = 0.5 + (g.xy - 0.5) * room * 1.1 + room * 0.34 * vec2(wave(a), 0.6 * wave(a * 1.0 + 0.25 + h.y));
    vec2 back = q - cell - at;
    if (length(back) > r * 1.5) continue;
    float turn = 2.0 * PI * (cycles(180.0 + floor(g.x * 420.0)) * (h.y < 0.5 ? 1.0 : -1.0) + h.z) + 0.9 * wave(a);
    vec2 dir = vec2(cos(turn), sin(turn));
    vec2 leaf = vec2(dot(back, dir), dot(back, vec2(-dir.y, dir.x))) / r;
    float tumble = cos(2.0 * PI * (cycles(500.0 + floor(g.y * 900.0)) + g.x));
    float flat_ = mix(0.28, 1.0, abs(tumble));
    float along = clamp(1.0 - leaf.x * leaf.x, 0.0, 1.0);
    float wide = 0.56 * along * (1.0 + 0.28 * leaf.x) * flat_;
    float aa = pxq / r;
    float body = (1.0 - smoothstep(-aa * 0.7, aa * 0.7, abs(leaf.y) - wide)) * step(abs(leaf.x), 1.0);
    float stem = (1.0 - smoothstep(0.03, 0.03 + aa, abs(leaf.y + 0.05 * leaf.x))) * step(-1.42, leaf.x) * step(leaf.x, -0.9);
    float cover = max(body, stem * 0.9);
    if (cover <= 0.0) continue;
    vec3 tone = h.y < 0.3 ? vec3(0.86, 0.35, 0.10) : h.y < 0.6 ? vec3(0.95, 0.63, 0.17) : h.y < 0.84 ? vec3(0.66, 0.34, 0.14) : vec3(0.62, 0.60, 0.22);
    float rib = 1.0 - 0.3 * (1.0 - smoothstep(0.02, 0.05 + aa, abs(leaf.y))) * body;
    // Lit on the side that faces the light, in its own shade on the other.
    float light = (tumble > 0.0 ? 1.0 : 0.74) * (0.82 + 0.3 * g.w) * rib * (0.9 + 0.18 * leaf.y);
    colour = over(vec4(tone * light, 1.0) * cover * 0.96 * layer.x, colour);
  }
  return colour;
}
`;

/** Drifting ash: grey flakes that flutter down slowly, a few with an edge still glowing, under a breath of smoke. */
export const ASH_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float count = 2.0 + uDetail;
  float most = 0.06 + uDensity * 0.6;
  float smoke = 0.2 * uDensity * smoothstep(0.25, 0.95, gust(p, px, 520.0));
  vec4 colour = vec4(vec3(0.27, 0.255, 0.25), 1.0) * smoke;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= count) break;
    vec2 q;
    float j;
    float pxq;
    vec2 layer = ladderLayer(p, px, 23.0, count, 4.0, i, q, j, pxq);
    if (layer.x <= 0.0) continue;
    q = staggered(q + eddy(eddyTurns(q, j)) * 0.65, j);
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 101.0);
    if (h.w >= most * mix(0.55, 1.3, lull(cell + 0.5, j))) continue;
    vec4 g = lifeHash(h, 5.0);
    float big = g.z * g.z;
    float r = clamp(mix(1.0, 2.7, layer.y) * (0.7 + 1.1 * big) * pxq, pxq * 0.7, 0.15);
    float room = 0.5 - r * 1.3;
    float a = cycles(520.0 + floor(h.x * 600.0)) + g.w;
    vec2 at = 0.5 + (g.xy - 0.5) * room * 1.2 + room * 0.3 * vec2(wave(a), 0.7 * wave(a + 0.3 + h.y));
    vec2 back = q - cell - at;
    if (length(back) > r * 1.6 + pxq) continue;
    float turn = 2.0 * PI * (cycles(300.0 + floor(g.x * 500.0)) + h.z);
    vec2 dir = vec2(cos(turn), sin(turn));
    vec2 flake = vec2(dot(back, dir), dot(back, vec2(-dir.y, dir.x)));
    // It turns over as it falls, and is torn: two flakes grown together, neither round.
    float thin = mix(0.3, 1.0, abs(wave(cycles(700.0 + floor(g.y * 800.0)) + g.x)));
    float one = length(flake / vec2(1.0, thin)) - r;
    float two = length((flake - r * vec2(0.55, 0.3 * thin)) / vec2(0.8, thin)) - r * 0.62;
    float cover = 1.0 - smoothstep(-pxq * 0.6, pxq * 0.8, min(one, two));
    vec3 grey = vec3(0.60, 0.585, 0.575) * (0.62 + 0.62 * h.z) * mix(0.8, 1.0, thin);
    float live = step(0.9, h.y) * (0.5 + 0.5 * wave(cycles(2600.0 + floor(h.x * 900.0)) + g.w)) * smoothstep(-r, 0.0, one);
    vec3 lit = grey + vec3(0.95, 0.34, 0.08) * live;
    colour = over(vec4(lit, 1.0) * cover * 0.86 * layer.x, colour);
  }
  return colour;
}
`;

/** Dust in the light: soft bands of light that run with the wind's direction, and motes that only shine inside them. */
export const MOTES_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float across = dot(p, acrossWind());
  float shafts = 0.5 + 0.3 * wave(across * 0.105 + cycles(31.0)) + 0.2 * wave(across * 0.247 - cycles(47.0) + 0.3);
  float shaft = smoothstep(0.28, 0.95, shafts);
  float beam = shaft * (0.05 + 0.13 * uDensity);
  vec4 colour = vec4(vec3(1.0, 0.92, 0.72) * beam, beam * 0.35);
  float count = 2.0 + uDetail;
  float most = 0.12 + uDensity * 0.7;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= count) break;
    vec2 q;
    float j;
    float pxq;
    vec2 layer = ladderLayer(p, px, 21.0, count, 4.0, i, q, j, pxq);
    if (layer.x <= 0.0) continue;
    q = staggered(q + eddy(eddyTurns(q, j)) * 0.5, j);
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 127.0);
    if (h.w >= most) continue;
    vec2 life = lifeOf(190.0 + floor(h.z * 230.0), h.y);
    vec4 g = lifeHash(h, life.y);
    float r = clamp(mix(0.65, 1.7, layer.y) * (0.65 + 0.9 * g.z * g.z) * pxq, pxq * 0.55, 0.1);
    float a = cycles(240.0 + floor(h.x * 260.0)) + g.w;
    vec2 at = 0.5 + (g.xy - 0.5) * 0.5 + 0.14 * vec2(wave(a), wave(a + 0.3 + h.y));
    vec2 f = q - cell;
    float d = length(f - at);
    float reach = min(r * 3.4, 0.22);
    float core = 1.0 - smoothstep(r * 0.4, r * 1.4, d);
    float glow = exp(-3.0 * d * d / (reach * reach)) * smoothstep(0.0, 0.08, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
    float shine = smoothstep(0.0, 0.2, life.x) * (1.0 - smoothstep(0.75, 1.0, life.x))
      * (0.55 + 0.45 * wave(cycles(900.0 + floor(g.w * 900.0)) + h.x)) * mix(0.14, 1.0, shaft) * layer.x;
    colour = over(vec4(vec3(1.0, 0.95, 0.82) * (core + glow * 0.4), core * 0.6 + glow * 0.1) * shine, colour);
  }
  return colour;
}
`;

export const OWN_WEATHER_GLSL: Readonly<Record<OwnWeatherKind, string>> = { fireflies: FIREFLIES_GLSL, leaves: LEAVES_GLSL, ash: ASH_GLSL, motes: MOTES_GLSL };

/** What the layers move at: in still air, in a gale, and each class's share and how far off the wind it heads, in degrees. */
export const OWN_WEATHER_DRIFTS: Readonly<Record<OwnWeatherKind, { calm: number; gale: number; classes: ReadonlyArray<readonly [share: number, off: number]> }>> = {
  fireflies: { calm: 0.015, gale: 0.3, classes: [[1, 0], [0.7, 24], [1.2, -18], [0.85, 9]] },
  leaves: { calm: 0.14, gale: 1.7, classes: [[1, 0], [0.8, 13], [1.22, -10], [0.9, 5]] },
  ash: { calm: 0.08, gale: 1.3, classes: [[1, 0], [0.74, -12], [1.26, 9], [0.88, -5]] },
  motes: { calm: 0.02, gale: 0.32, classes: [[1, 0], [0.7, 21], [1.25, -16], [0.85, 8]] },
};

/** The four drifts of a weather's layers (`DriftTrack`): Atlas's for its own kinds. */
export function velocitiesOf({ kind, direction, speed, density }: BoardWeather): readonly number[] {
  if (isAtlasWeather(kind)) return weatherVelocities({ kind, direction, speed, density });
  const { calm, gale, classes } = OWN_WEATHER_DRIFTS[kind];
  const pace = calm + (gale - calm) * speed;
  return classes.flatMap(([share, off]) => {
    const way = windVector(direction + off);
    return [way.x * pace * share, way.y * pace * share];
  });
}
