import { describe, expect, it } from 'vitest';
import type { Character, SceneSnapshot } from '@atlas-vtt/api-types';
import type { ProjectionContext } from '../../../src/app/online/scene/projectForPlayers';
import { heroesOf } from '../../../src/app/online/scene/heroes';
import { isPlayerSceneBody } from '../../../src/app/online/scene/sceneValidation';
import { CONTROLLED_RING_COLOR, createTokensLayer } from '../../../src/app/online/view/layers/tokensLayer';
import { character, frameOf, MAP, PENDING, ready, scene } from './lightingFixtures';
import { frame, RecordingSurface } from './recordingSurface';
import { coverageOfFog, fakeAssetIds, playerScene, playerToken, projectForPlayers, sceneBody, snapshotOf } from './sceneFixtures';

const RULES = { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true };
const context = (overrides: Partial<ProjectionContext> = {}): ProjectionContext => ({
  sceneId: 'scene-1', rules: RULES, coverage: coverageOfFog({}), assets: fakeAssetIds(), mapSize: MAP, isHero: (id) => id === 'anna' || id === 'ben', ...overrides,
});
const tokens = {
  anna: character('anna', 140, 140), ben: character('ben', 800, 600), wolf: character('wolf', 700, 600),
};
const lit = (all: Record<string, Character>): SceneSnapshot => scene({ ambient: 0 }, { tokens: all });

describe('a hero nothing shows just now', () => {
  it('stays on a lit map, marked, while a foe in the dark is not sent', () => {
    const state = lit(tokens);
    const lighting = frameOf(state, ready({ anna: 'seen', ben: 'unseen', wolf: 'unseen' }, (x) => x < 400));
    const sent = projectForPlayers(state, context({ lighting }));
    expect(Object.keys(sent.tokens)).toEqual(['anna', 'ben']);
    expect(sent.tokens.anna).not.toHaveProperty('kept');
    expect(sent.tokens.ben).toMatchObject({ kept: true, x: 800, y: 600 });
    expect(isPlayerSceneBody(sceneBody(sent))).toBe(true);
  });

  it("stays under the GM's fog", () => {
    const fog = coverageOfFog({ f: { id: 'f', kind: 'fog', type: 'rectangle', timestamp: 1, isErasing: false, x: 0, y: 0, width: 1000, height: 800 } });
    const sent = projectForPlayers(snapshotOf({ objects: lit(tokens).objects }), context({ coverage: fog }));
    expect(Object.entries(sent.tokens).map(([id, token]) => [id, token.kept])).toEqual([['anna', true], ['ben', true]]);
  });

  it('goes where the GM hides the token, keeps it beside the map, hides the map, or the light cannot be read yet', () => {
    const away = lit({ anna: character('anna', 140, 140, { isHidden: true }), ben: character('ben', 800, 600, { offMap: true } as Partial<Character>) });
    expect(projectForPlayers(away, context({ lighting: frameOf(away, ready({}, () => false)) })).tokens).toEqual({});
    const state = lit(tokens);
    expect(projectForPlayers(state, context({ lighting: frameOf(state, PENDING) })).tokens).toEqual({});
    expect(projectForPlayers(state, context({ lighting: null })).tokens).toEqual({});
    expect(projectForPlayers(state, context({ lighting: frameOf(state, ready({ anna: 'seen' }, () => true)), rules: { ...RULES, curtain: true } as ProjectionContext['rules'] })).tokens).toEqual({});
  });

  it("is a token a player controls, or one Atlas knows as a player's character", () => {
    const state = lit(tokens);
    const known = { rules: {}, speedOf: () => null, isPlayers: (token: unknown) => (token as Character).id === 'ben' } as unknown as NonNullable<ProjectionContext['movement']>;
    const isHero = heroesOf(state, (id) => id === 'anna', known);
    expect(['anna', 'ben', 'wolf'].map(isHero)).toEqual([true, true, false]);
  });

  it('is drawn over the fog, whole, with the ring of its player', () => {
    const layer = createTokensLayer();
    const surface = new RecordingSurface();
    const shown = { ...playerScene({ tokens: { foe: playerToken(), hero: playerToken({ x: 300, kept: true, downed: true }) } }), initiative: null };
    const overlay = { controlled: new Set(['hero']), positions: new Map() };
    layer.draw(surface, frame(shown, { overlay }));
    expect(surface.ops('tokenRing').map(({ x }) => x)).toEqual([100]);
    const before = surface.calls.length;
    layer.drawOverFog?.(surface);
    const over = surface.calls.slice(before);
    expect(over.filter(({ op }) => op === 'tokenRing').every((call) => 'x' in call && call.x === 300)).toBe(true);
    expect(over.some((call) => call.op === 'circle' && 'style' in call && (call.style as { stroke?: string }).stroke === CONTROLLED_RING_COLOR)).toBe(true);
    // Once: the next frame says anew who is kept.
    const drawn = surface.calls.length;
    layer.drawOverFog?.(surface);
    expect(surface.calls.length).toBe(drawn);
  });

  it('keeps its bars from starting over at each frame', () => {
    let time = 0;
    const layer = createTokensLayer({ now: () => time, reducedMotion: () => false });
    const bar = (share: number) => ({ key: 'hp', label: 'HP', share, color: '#ff0000' });
    const paint = (share: number): void => {
      const surface = new RecordingSurface();
      layer.draw(surface, frame({ ...playerScene({ tokens: { hero: playerToken({ kept: true, resources: [bar(share)] as never }) } }), initiative: null }));
      layer.drawOverFog?.(surface);
    };
    paint(1);
    paint(0.5);
    time = 100;
    expect(layer.animating?.()).toBe(true);
    time = 5000;
    paint(0.5);
    expect(layer.animating?.()).toBe(false);
  });
});
