import type { WoundTrack } from '../../../src/app/online/scene/projectStage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Character, MenuItem, ResourceDefinition, TokenMenuContext } from '@atlas-vtt/api-types';
import { sceneAssetIds } from '../../../src/app/online/assets/assetIds';
import { entranceOf, entranceProvider, personProvider } from '../../../src/app/online/gm-ui/entranceMenu';
import { GmSession } from '../../../src/app/online/GmSession';
import { onlineSessionStore, resetOnlineSessionStore } from '../../../src/app/online/onlineSessionStore';
import { PlayerSession } from '../../../src/app/online/PlayerSession';
import { FogCoverage } from '../../../src/app/online/scene/FogCoverage';
import { AssetRegistry } from '../../../src/app/online/scene/AssetRegistry';
import type { ProjectionContext } from '../../../src/app/online/scene/projectForPlayers';
import { projectForPlayers as projectWithMemo } from '../../../src/app/online/scene/projectForPlayers';
import { createProjectionMemo } from '../../../src/app/online/scene/projectRecords';
import { SceneHub } from '../../../src/app/online/scene/SceneHub';
import { isPlayerSceneBody } from '../../../src/app/online/scene/sceneValidation';
import type { PlayerScene } from '../../../src/app/online/scene/sceneTypes';
import { SceneAssignments } from '../../../src/app/online/split/SceneAssignments';
import { cardsLast } from '../../../src/app/online/page/cardTimes';
import { CARDS_SPARE_MS, ENTRANCE_KEPT_MS, FATE_KEPT_MS, screensOf, Stage, type StageMemory } from '../../../src/app/online/stage';
import { readStageMemory } from '../../../src/connect/stageMemory';
import { endPictureOnNextMap } from '../../../src/app/online/stageMaps';
import { ENTRANCE_LABEL, PERSON_HIDE_LABEL, PERSON_IN_LABEL, PERSON_OUT_LABEL, PERSON_TELL_LABEL, PERSON_UNKNOWN_LABEL } from '../../../src/app/online/ui/onlineCopy';
import { MemoryNetwork } from '../../fake/MemoryTransport';
import { memoryImageFiles, nodeHash } from './assetFixtures';
import { presenter, sceneView, type ViewState } from './presentedFixtures';
import { coverageOfFog, createDefaultInitiativeState, fakeAssetIds, fingerprint, playerScene, projectForPlayers, sceneBody, snapshotOf } from './sceneFixtures';

const HP: ResourceDefinition = { key: 'hp', name: 'HP', field: 'hp', direction: 'drains', color: '#22c55e', defeatedWhenSpent: true, visibleToPlayers: false };
const RULES = { showGrid: true, showTokenNameplates: true, showWidgets: true, showInitiative: true };
const hero = (id: string, overrides: Partial<Character> = {}): Character => ({
  id, kind: 'character', x: 140, y: 140, imagePath: `art/${id}.png`, name: id, resources: { hp: { current: 7, max: 10 } }, ...overrides,
});
const context = (overrides: Partial<ProjectionContext> = {}): ProjectionContext => ({
  sceneId: 's', rules: RULES, coverage: FogCoverage.EMPTY, assets: fakeAssetIds(), mapSize: { width: 1000, height: 800 }, resources: [HP], ...overrides,
});
const stateWith = (tokens: Record<string, Character>) => {
  const state = snapshotOf({ background: 'maps/a.png' });
  return { ...state, objects: { ...state.objects, tokens } };
};
const ENTERS = { path: 'SECRET/king.png', name: 'The Rat King', line: 'Lord of the drains', ring: '#a855f7' };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); resetOnlineSessionStore(); });

describe('the stage', () => {
  it('holds one picture, remembers what each was called, and is empty after hosting', () => {
    const stage = new Stage();
    let heard = 0;
    stage.subscribe(() => { heard += 1; });
    stage.showPicture(null);
    expect(heard).toBe(0);
    stage.showPicture({ path: 'a.png', title: '  The harbour ' });
    stage.showPicture({ path: 'b.png', title: 'x'.repeat(300) });
    expect(stage.picture()?.title).toHaveLength(120);
    stage.showPicture({ path: 'a.png', title: 'The harbour' });
    expect(stage.recent()).toEqual(['a.png', 'b.png']);
    expect(stage.lookOf('a.png')).toEqual({ title: 'The harbour' });
    expect(stage.lookOf('never.png')).toEqual({ title: '' });
    stage.enter(ENTERS);
    stage.clear();
    expect([stage.picture(), stage.entrance()]).toEqual([null, null]);
  });

  it('lets an entrance go by itself, and counts the same one asked for twice as two', () => {
    const stage = new Stage();
    stage.enter(ENTERS);
    const first = stage.entrance()!.id;
    vi.advanceTimersByTime(ENTRANCE_KEPT_MS - 1);
    stage.enter(ENTERS);
    expect(stage.entrance()!.id).toBeGreaterThan(first);
    // The first one's time is up: the second stays its own time.
    vi.advanceTimersByTime(ENTRANCE_KEPT_MS - 1);
    expect(stage.entrance()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(stage.entrance()).toBeNull();
  });
});

describe('who stands in the picture', () => {
  const ORLA = { path: 'SECRET/orla.png', name: 'Orla', ring: '#112233', known: false, token: 'king' };

  it('is there only while the picture is, and a new place is a new company', () => {
    const stage = new Stage();
    stage.addPerson(ORLA);
    expect(stage.people()).toEqual([]);
    stage.showPicture({ path: 'a.png', title: '' });
    stage.addPerson(ORLA);
    stage.addPerson({ path: 'b.png', name: '', ring: null, known: false });
    // The token that stands there already is not there twice.
    stage.addPerson({ ...ORLA, name: 'Orla the Grey' });
    expect(stage.people().map(({ name }) => name)).toEqual(['Orla the Grey', '']);
    stage.showPicture({ path: 'a.png', title: 'The harbour' });
    expect(stage.people()).toHaveLength(2);
    stage.removePerson(stage.people()[1]!.id);
    expect(stage.people()).toHaveLength(1);
    stage.showPicture({ path: 'b.png', title: '' });
    expect(stage.people()).toEqual([]);
  });

  it('goes to players as "???" until the name is told, and never with a path', () => {
    const stage = new Stage();
    stage.showPicture({ path: 'SECRET/a.png', title: '', mood: 'SECRET-mood', weather: { kind: 'leaves', direction: 90, speed: 0.2, density: 0.4 } });
    stage.addPerson(ORLA);
    const project = () => projectForPlayers(stateWith({}), context({ stage: { picture: stage.picture(), entrance: null, people: stage.people() } }));
    let scene = project();
    expect(scene.stage?.picture?.people).toEqual([{ id: expect.any(String), image: expect.any(String), name: '???', ring: '#112233' }]);
    expect(scene.stage?.picture?.weather).toEqual({ kind: 'leaves', direction: 90, speed: 0.2, density: 0.4 });
    expect(JSON.stringify(scene)).not.toMatch(/SECRET|Orla|king/);
    stage.tellName(stage.people()[0]!.id, true);
    scene = project();
    expect(scene.stage?.picture?.people?.[0]?.name).toBe('Orla');
    expect(isPlayerSceneBody(sceneBody(scene))).toBe(true);
  });

  it('is put there, named and taken away from the token\u2019s menu', () => {
    const stage = new Stage();
    const provide = personProvider({ snapshot: () => stateWith({ king: hero('king'), nameless: hero('nameless', { name: '' }) }) }, stage);
    const menu = (tokenId = 'king'): MenuItem[] => provide({ viewId: 'v', kind: 'map', isPlayerView: false, tokenId, tokenKind: 'character' } as TokenMenuContext);
    const labels = (tokenId?: string): string[] => menu(tokenId).map(({ label }) => label);
    onlineSessionStore.setState({ status: 'hosting' });
    expect(labels()).toEqual([]);
    stage.showPicture({ path: 'a.png', title: '' });
    expect([labels(), labels('nameless')]).toEqual([[PERSON_IN_LABEL, PERSON_UNKNOWN_LABEL], [PERSON_UNKNOWN_LABEL]]);
    menu()[1]!.onClick!();
    expect(labels()).toEqual([PERSON_TELL_LABEL, PERSON_OUT_LABEL]);
    menu()[0]!.onClick!();
    expect([labels(), stage.people()[0]!.known]).toEqual([[PERSON_HIDE_LABEL, PERSON_OUT_LABEL], true]);
    menu()[1]!.onClick!();
    expect(stage.people()).toEqual([]);
  });
});

describe('a title card and a death move', () => {
  it('makes screens of lines, an empty line between them', () => {
    expect(screensOf(' The war ended.\nThree years ago. \n\n  \nNow.\n')).toEqual([['The war ended.', 'Three years ago.'], ['Now.']]);
    expect(screensOf(' \n\n ')).toEqual([]);
    expect(screensOf(Array.from({ length: 40 }, () => 'x'.repeat(500)).join('\n\n')).map((lines) => lines[0]!.length)).toEqual(Array.from({ length: 12 }, () => 240));
  });

  it('is over by itself, unless the GM lets it stay', () => {
    const stage = new Stage();
    expect(stage.showCards(' ', false)).toBe(false);
    stage.showCards('One.\n\nTwo.', false);
    vi.advanceTimersByTime(cardsLast([['One.'], ['Two.']]) + CARDS_SPARE_MS - 1);
    expect(stage.cards()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(stage.cards()).toBeNull();
    stage.showCards('One.', true);
    vi.advanceTimersByTime(3_600_000);
    expect(stage.cards()).toMatchObject({ stays: true });
    stage.tellFate({ path: null, name: 'Rook', ring: null, move: 'risk', hope: 3, fear: 9 });
    expect(stage.fate()).toMatchObject({ move: 'risk', hope: 3, fear: 9 });
    vi.advanceTimersByTime(FATE_KEPT_MS);
    expect(stage.fate()).toBeNull();
    stage.clear();
    expect(stage.cards()).toBeNull();
  });

  it('reaches players over the curtain too, checked on arrival', () => {
    const given = { picture: null, entrance: null, cards: { id: 2, screens: [['Now.']], stays: true }, fate: { id: 3, path: 'SECRET/rook.png', name: 'Rook', ring: '#aa0000', move: 'avoid' as const, hope: 4 } };
    const scene = projectForPlayers(stateWith({}), context({ stage: given, rules: { ...RULES, curtain: true } as ProjectionContext['rules'] }));
    expect(scene.stage).toEqual({ picture: null, entrance: null, cards: { id: 2, screens: [['Now.']], stays: true }, fate: { id: 3, name: 'Rook', image: expect.any(String), ring: '#aa0000', move: 'avoid', hope: 4 } });
    expect(JSON.stringify(scene)).not.toContain('SECRET');
    const valid = (over: object): boolean => isPlayerSceneBody({ ...sceneBody(scene), stage: { ...scene.stage, ...over } });
    expect(valid({})).toBe(true);
    expect(valid({ cards: { id: 2, screens: [['x'.repeat(241)]] } })).toBe(false);
    expect(valid({ cards: { id: 2, screens: 'Now.' } })).toBe(false);
    expect(valid({ fate: { ...scene.stage!.fate, hope: 13 } })).toBe(false);
    expect(valid({ fate: { ...scene.stage!.fate, move: 'flee' } })).toBe(false);
    expect(sceneAssetIds(playerScene({ stage: { picture: null, entrance: null, fate: { id: 3, name: 'Rook', image: fingerprint(5), ring: null, move: 'blaze' } } }))).toContain(fingerprint(5));
  });
});

describe('what the stage remembers', () => {
  it('is how each picture was shown and the title cards kept, and only what is well-formed comes back', () => {
    const stage = new Stage();
    let saved: StageMemory = { looks: {}, cards: [] };
    stage.useMemory(saved, (memory) => { saved = memory; });
    stage.showPicture({ path: 'a.png', title: 'The harbour', mood: 'mood-1', weather: { kind: 'mist', direction: 0, speed: 0.1, density: 0.9 } });
    stage.keepCards(' One.\nTwo. ');
    stage.keepCards('One.\nTwo.\nThree.', 'One.\nTwo.');
    stage.keepCards('Another.');
    const later = new Stage();
    later.useMemory(readStageMemory(JSON.parse(JSON.stringify(saved))), () => {});
    expect(later.lookOf('a.png')).toEqual({ title: 'The harbour', mood: 'mood-1', weather: { kind: 'mist', direction: 0, speed: 0.1, density: 0.9 } });
    expect(later.recent()).toEqual(['a.png']);
    expect(later.keptCards()).toEqual(['Another.', 'One.\nTwo.\nThree.']);
    later.dropCards('Another.');
    expect(later.keptCards()).toHaveLength(1);
    expect(readStageMemory({ looks: { a: 'x', b: { title: 3 }, c: { title: 'C', mood: 4, weather: { kind: 'frogs' } } }, cards: ['ok', 7] })).toEqual({ looks: { c: { title: 'C' } }, cards: ['ok'] });
    expect(readStageMemory(null)).toEqual({ looks: {}, cards: [] });
  });
});

describe('what players get of it', () => {
  const given = { picture: { path: 'SECRET/harbour.png', title: 'The harbour' }, entrance: { ...ENTERS, id: 4 } };

  it('is a scene field only where the session has a stage, without any path', () => {
    const state = stateWith({ anna: hero('anna'), wolf: hero('wolf'), gone: hero('gone', { isHidden: true } as Partial<Character>) });
    expect(projectForPlayers(state, context())).not.toHaveProperty('stage');
    expect(projectForPlayers(state, context({ stage: { picture: null, entrance: null } })).stage).toBeNull();
    const scene = projectForPlayers(state, context({ stage: given, isHero: (id) => id !== 'wolf' }));
    // A token the GM hid has no portrait.
    expect(scene.stage?.picture?.title).toBe('The harbour');
    expect(scene.stage?.picture?.heroes).toEqual([{ id: 'anna', name: 'anna', image: expect.any(String), ring: expect.any(String), resources: [], downed: false }]);
    expect(scene.stage?.entrance).toMatchObject({ id: 4, name: 'The Rat King', line: 'Lord of the drains', ring: '#a855f7' });
    expect(JSON.stringify(scene)).not.toContain('SECRET');
    expect(isPlayerSceneBody(sceneBody(scene))).toBe(true);
  });

  it('has the heroes under it wherever their tokens are, and says nothing of where', () => {
    const fog = coverageOfFog({ f: { id: 'f', kind: 'fog', type: 'rectangle', timestamp: 1, isErasing: false, x: 0, y: 0, width: 1000, height: 800 } });
    const state = stateWith({ anna: hero('anna', { resources: { hp: { current: 0, max: 10 } } }), ben: hero('ben', { offMap: true } as Partial<Character>) });
    const scene = projectForPlayers(state, context({ coverage: fog, rules: { ...RULES, showTokenNameplates: false }, stage: given, isHero: () => true }));
    expect(Object.keys(scene.tokens)).toEqual(['anna']);
    expect(scene.stage?.picture?.heroes.map(({ id, name, downed }) => [id, name, downed])).toEqual([['anna', 'anna', true], ['ben', 'ben', false]]);
    expect(Object.keys(scene.stage!.picture!.heroes[0]!)).not.toContain('x');
    expect(isPlayerSceneBody(sceneBody(scene))).toBe(true);
  });

  it('loses the picture behind the curtain, while an entrance plays over it', () => {
    const scene = projectForPlayers(stateWith({ anna: hero('anna') }), context({ stage: given, isHero: () => true, rules: { ...RULES, curtain: true } as ProjectionContext['rules'] }));
    expect(scene.stage?.picture).toBeNull();
    expect(scene.stage?.entrance?.id).toBe(4);
  });

  it('lets its files through, and is checked on arrival', () => {
    const stage = { picture: { asset: fingerprint(7), title: 'Harbour', heroes: [{ id: 'anna', name: 'Anna', image: fingerprint(9), ring: null, resources: [], downed: false }] }, entrance: { id: 1, asset: fingerprint(8), name: 'A', line: '', ring: null } };
    expect(sceneAssetIds(playerScene({ stage }))).toEqual(expect.arrayContaining([fingerprint(7), fingerprint(8), fingerprint(9)]));
    const valid = (over: unknown): boolean => isPlayerSceneBody({ ...sceneBody(playerScene()), stage: over });
    expect(isPlayerSceneBody(sceneBody(playerScene()))).toBe(true);
    expect(valid(null)).toBe(true);
    expect(valid(stage)).toBe(true);
    expect(valid({ ...stage, picture: { ...stage.picture, title: 'x'.repeat(121) } })).toBe(false);
    expect(valid({ ...stage, picture: { ...stage.picture, heroes: Array.from({ length: 13 }, (_, i) => ({ ...stage.picture.heroes[0], id: `h${i}` })) } })).toBe(false);
    expect(valid({ ...stage, picture: { ...stage.picture, heroes: ['anna'] } })).toBe(false);
    expect(valid({ ...stage, entrance: { ...stage.entrance, ring: 'url(x)' } })).toBe(false);
    expect(valid({ ...stage, entrance: { ...stage.entrance, id: 1.5 } })).toBe(false);
  });
});

describe('hits', () => {
  const hitsAfter = (steps: ReadonlyArray<{ current: number; max: number }>, definition: ResourceDefinition = HP): Array<number | undefined> => {
    const memo = createProjectionMemo();
    return steps.map((hp) => projectWithMemo(stateWith({ wolf: hero('wolf', { resources: { hp } }) }), context({ resources: [definition] }), memo).tokens.wolf!.hits);
  };

  it('count each time a token loses some of what defeats it, whether or not players see how much', () => {
    expect(hitsAfter([{ current: 7, max: 10 }, { current: 4, max: 10 }, { current: 4, max: 10 }, { current: 6, max: 10 }, { current: 0, max: 10 }])).toEqual([undefined, 1, 1, 1, 2]);
    // Another stat block, a level: no blow.
    expect(hitsAfter([{ current: 7, max: 10 }, { current: 4, max: 4 }, { current: 3, max: 4 }])).toEqual([undefined, undefined, 1]);
    expect(hitsAfter([{ current: 0, max: 6 }, { current: 2, max: 6 }, { current: 1, max: 6 }], { ...HP, direction: 'fills' })).toEqual([undefined, 1, 1]);
  });

  it('of a hero are counted where their sheet marks them, from the first mark on, whatever the collection calls HP', () => {
    const after = (track: WoundTrack | null, steps: ReadonlyArray<number | null>, isHero = true): Array<number | undefined> => {
      const memo = createProjectionMemo();
      const asked = context({ resources: [HP], isHero: () => isHero, woundsOf: () => track });
      return steps.map((current) => projectWithMemo(stateWith({ anna: hero('anna', { resources: current === null ? {} : { hitpoint: { current, max: 5 } } }) }), asked, memo).tokens.anna!.hits);
    };
    expect(after({ key: 'hitpoint', max: 5, counts: 'down' }, [null, 4, 3, 5, 0])).toEqual([undefined, 1, 2, 2, 3]);
    expect(after({ key: 'hitpoint', max: 5, counts: 'up' }, [null, 1, 0, 2])).toEqual([undefined, 1, 1, 2]);
    // Without a sheet, and for a token nobody plays, that field means nothing.
    expect(after(null, [5, 3])).toEqual([undefined, undefined]);
    expect(after({ key: 'hitpoint', max: 5, counts: 'down' }, [5, 3], false)).toEqual([undefined, undefined]);
  });

  it('take no notice of what does not defeat a token', () => {
    expect(hitsAfter([{ current: 7, max: 10 }, { current: 4, max: 10 }], { ...HP, defeatedWhenSpent: false })).toEqual([undefined, undefined]);
  });
});

describe('an entrance from a token', () => {
  const ctx = (overrides: Partial<TokenMenuContext> = {}): TokenMenuContext => ({ viewId: 'v', kind: 'map', isPlayerView: false, tokenId: 'king', tokenKind: 'character', ...overrides } as TokenMenuContext);

  it('starts from its art, its ring and the name the GM knows it by', () => {
    const of = (token: Partial<Character>) => entranceOf(stateWith({ king: hero('king', token) }), 'king');
    expect(of({ name: ' Rat King ', ringColor: '#112233' })).toEqual({ path: 'art/king.png', name: 'Rat King', line: '', ring: '#112233' });
    expect(of({ name: '', statblockName: 'Rat King Horde' } as Partial<Character>)?.name).toBe('Rat King Horde');
    expect(of({ showRing: false } as Partial<Character>)?.ring).toBeNull();
    expect(of({ imagePath: '' })).toBeNull();
    expect(entranceOf(null, 'king')).toBeNull();
  });

  it('is in the menu while hosting only, for hidden tokens too, and never in a player window', () => {
    const ask = vi.fn();
    const provide = entranceProvider({ snapshot: () => stateWith({ king: hero('king', { isHidden: true } as Partial<Character>) }) }, ask);
    expect(provide(ctx())).toEqual([]);
    onlineSessionStore.setState({ status: 'hosting' });
    const items: MenuItem[] = provide(ctx());
    expect(items.map(({ label }) => label)).toEqual([ENTRANCE_LABEL]);
    items[0]!.onClick!();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ path: 'art/king.png', name: 'king' }));
    expect(provide(ctx({ isPlayerView: true }))).toEqual([]);
    expect(provide(ctx({ tokenId: 'nobody' }))).toEqual([]);
  });
});

describe('in a session', () => {
  const setup = async (images: Record<string, string>) => {
    const network = new MemoryNetwork();
    const gm = new GmSession(network.host('gm'), { title: 'Vault', onJoinRequest: (player) => gm.allow(player.playerId), onRequestClosed: () => {}, onPlayersChanged: () => {} });
    gm.start();
    const presented = presenter();
    const state: ViewState = {
      background: 'maps/tavern.png', grid: null, objects: { tokens: { anna: hero('anna'), wolf: hero('wolf') }, fog: {}, pins: {}, texts: {}, drawings: {}, walls: {}, lights: {}, audios: {} },
      widgetSettings: { widgets: {}, globalVisible: true, position: 'top', scale: 1 }, widgetValues: {}, initiative: createDefaultInitiativeState(), initiativeTrackerOpen: false,
      isMapLoading: false, mapLoaded: true, mapPath: 'maps/tavern.atlasmap',
    } as unknown as ViewState;
    const view = sceneView(presented, state);
    const stage = new Stage();
    const heroes = new Set<string>();
    const hub = new SceneHub({
      tabs: null, assignments: new SceneAssignments(), session: gm, presented, notify: () => {},
      settings: { getLocalPlayerViewSettings: () => RULES, onChange: () => () => {} },
      assets: new AssetRegistry({ files: memoryImageFiles(images).source, notify: () => {}, hash: nodeHash }),
      resources: () => [HP], stage, isHero: (tokenId) => heroes.has(tokenId),
    });
    hub.start();
    presented.present(view.view, view.tavern);
    let scene: PlayerScene | null = null;
    const player = new PlayerSession({ hostId: 'gm', name: 'Anna', playerKey: 'k', clientVersion: '1', transport: network.client(), onChange: () => {}, onScene: (next) => { scene = next; } });
    player.start();
    const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(400);
    await settle();
    return { stage, heroes, hub, presented, view, settle, scene: () => scene! };
  };

  it('reaches players as the GM asks for it, with the portraits of the tokens they control', async () => {
    const t = await setup({ 'art/harbour.png': 'harbour', 'maps/tavern.png': 'tavern', 'art/king.png': 'king' });
    expect(t.scene().stage).toBeNull();
    t.heroes.add('anna');
    t.stage.showPicture({ path: 'art/harbour.png', title: 'The harbour' });
    await t.settle();
    expect(t.scene().stage?.picture).toMatchObject({ asset: expect.any(String), title: 'The harbour', heroes: [{ id: 'anna' }] });
    t.heroes.add('wolf');
    t.hub.heroesChanged();
    await t.settle();
    expect(t.scene().stage?.picture?.heroes.map(({ id }) => id)).toEqual(['anna', 'wolf']);
    t.stage.enter({ ...ENTERS, path: 'art/king.png' });
    await t.settle();
    expect(t.scene().stage?.entrance).toMatchObject({ asset: expect.any(String), name: 'The Rat King' });
    t.stage.clear();
    await t.settle();
    expect(t.scene().stage).toBeNull();
  });

  it('ends the picture when the GM presents another map, not when the same one comes back', async () => {
    const t = await setup({ 'art/harbour.png': 'harbour' });
    const stop = endPictureOnNextMap(t.presented, t.stage);
    t.stage.showPicture({ path: 'art/harbour.png', title: '' });
    t.presented.present(t.view.view, t.view.tavern);
    expect(t.stage.picture()).not.toBeNull();
    t.presented.present(t.view.view, t.view.dungeon);
    expect(t.stage.picture()).toBeNull();
    t.stage.showPicture({ path: 'art/harbour.png', title: '' });
    stop();
    t.presented.present(t.view.view, t.view.tavern);
    expect(t.stage.picture()).not.toBeNull();
  });
});
