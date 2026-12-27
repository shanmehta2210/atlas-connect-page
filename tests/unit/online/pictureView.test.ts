import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENTRANCE_LEAVE_MS, ENTRANCE_MS, ENTRANCE_WAIT_MS, EntranceView } from '../../../online-client/entranceView.mts';
import { PERSON_OUT_MS } from '../../../online-client/peopleRow.mts';
import { PICTURE_FADE_MS, PictureView } from '../../../online-client/pictureView.mts';
import type { DecodedImage } from '../../../src/app/online/assets/AssetLoader';
import { driftOf } from '../../../src/app/online/page/pictureDrift';
import type { PlayerEntrance, PlayerPortrait, PlayerScene } from '../../../src/app/online/scene/sceneTypes';
import { decodedImage } from './recordingSurface';
import { playerScene } from './sceneFixtures';

const portrait = (id: string, overrides: Partial<PlayerPortrait> = {}): PlayerPortrait => ({ id, name: id, image: null, ring: '#ffffff', resources: [], downed: false, ...overrides });

const make = <K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] => document.body.appendChild(document.createElement(tag));

beforeEach(() => { vi.useFakeTimers(); document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); });

describe('how a picture fills the screen', () => {
  it('covers it whatever the shapes, gliding along the side that does not fit', () => {
    const laptop = driftOf({ width: 1280, height: 720 }, { width: 1920, height: 1080 }, 1)!;
    expect([laptop.width, laptop.height, laptop.x, laptop.y]).toEqual([1280, 720, 0, 0]);
    const phone = driftOf({ width: 390, height: 844 }, { width: 1920, height: 1080 }, 3)!;
    expect(phone.height).toBeCloseTo(844);
    expect(phone.width).toBeGreaterThan(1500);
    expect(phone.x).toBeCloseTo((phone.width - 390) / 2);
    expect(phone.duration).toBeGreaterThan(laptop.duration);
  });

  it('is never drawn with more pixels than the picture has, nor with endless ones', () => {
    expect(driftOf({ width: 2560, height: 1440 }, { width: 640, height: 360 }, 2)!.pixels).toEqual({ width: 640, height: 360 });
    const huge = driftOf({ width: 3840, height: 2160 }, { width: 12000, height: 6750 }, 2)!.pixels;
    expect(Math.max(huge.width, huge.height)).toBeLessThanOrEqual(4096);
    expect(driftOf({ width: 0, height: 0 }, { width: 10, height: 10 }, 1)).toBeNull();
  });
});

describe('who the heroes meet in it, and its weather', () => {
  const setup = () => {
    const images = new Map([['harbour', decodedImage(1600, 900)], ['cliff', decodedImage(1600, 900)], ['face', decodedImage(300, 400)]]);
    const parts = { panel: make('div'), title: make('p'), heroes: make('ul'), people: make('ul') };
    const paints: string[] = [];
    const disposed = vi.fn();
    Object.defineProperties(parts.panel, { clientWidth: { value: 800 }, clientHeight: { value: 450 } });
    const view = new PictureView({
      ...parts, images: (id) => images.get(id) ?? null, onCover: () => {}, onOwnHero: () => {},
      weather: { painter: (canvas) => { canvas(); return { paint: (paint) => { paints.push(`${paint.kind} ${paint.cell}`); return null; }, dispose: disposed }; }, quality: () => ({ fps: 30, detail: 1, coarseness: 1 }) },
    });
    const show = (extra: object, asset = 'harbour'): void => view.update(playerScene({ stage: { picture: { asset, title: '', heroes: [], ...extra }, entrance: null } }));
    const names = (): Array<string | null> => [...parts.people.querySelectorAll('.person:not(.is-leaving) .person-name')].map((name) => name.textContent);
    return { view, show, names, paints, disposed, ...parts };
  };
  const someone = (id: string, name: string, ring: string | null = '#ffffff') => ({ id, name, image: 'face', ring });

  it('stands them over the heroes, tells a name when the GM does, and lets each go alone', () => {
    const t = setup();
    t.show({ people: [someone('a', 'Orla'), someone('b', '???', null)] });
    expect([t.people.hidden, t.names()]).toEqual([false, ['Orla', '???']]);
    const [first, second] = [...t.people.querySelectorAll('.person-art')];
    expect([first!.classList.contains('is-framed'), second!.classList.contains('is-framed')]).toEqual([true, false]);
    t.show({ people: [someone('b', 'Vesk')] });
    expect(t.names()).toEqual(['Vesk']);
    vi.advanceTimersByTime(PERSON_OUT_MS);
    expect(t.people.children).toHaveLength(1);
    t.view.update(playerScene({ stage: null }));
    vi.advanceTimersByTime(PICTURE_FADE_MS);
    expect([t.people.hidden, t.people.children.length]).toEqual([true, 0]);
  });

  it('has weather over the picture and never over the next one that has none', () => {
    const t = setup();
    const weather = { kind: 'fireflies', direction: 135, speed: 0.3, density: 0.5 };
    t.show({ weather });
    expect(t.paints[0]).toBe('fireflies 45');
    expect(t.panel.querySelectorAll('.stage-weather')).toHaveLength(1);
    // The next picture comes in under it.
    t.show({ weather }, 'cliff');
    expect(t.panel.lastElementChild?.className).toBe('stage-weather');
    t.show({ weather: { ...weather, kind: 'frogs' } }, 'cliff');
    expect(t.disposed).toHaveBeenCalledTimes(1);
    expect(t.panel.querySelector('.stage-weather')).toBeNull();
  });
});

describe('the picture of a place', () => {
  const setup = () => {
    const images = new Map<string, DecodedImage>();
    const covers: boolean[] = [];
    const onOwnHero = vi.fn();
    const parts = { panel: make('div'), title: make('p'), heroes: make('ul'), people: make('ul') };
    const view = new PictureView({ ...parts, images: (id) => images.get(id) ?? null, onCover: (now) => covers.push(now), onOwnHero });
    const scene = (asset: string | null, title = '', heroes: PlayerPortrait[] = []): PlayerScene => playerScene({ stage: asset === null ? null : { picture: { asset, title, heroes }, entrance: null } });
    return { view, images, covers, onOwnHero, scene, ...parts };
  };

  it('waits for its file, then covers the map and says its name for a while', () => {
    const t = setup();
    t.view.update(t.scene('harbour', 'The harbour'));
    expect(t.panel.hidden).toBe(true);
    expect(t.covers).toEqual([]);
    t.images.set('harbour', decodedImage(1600, 900));
    t.view.refresh();
    expect(t.panel.hidden).toBe(false);
    expect(t.covers).toEqual([true]);
    expect([t.title.hidden, t.title.textContent]).toEqual([false, 'The harbour']);
    vi.advanceTimersByTime(6_000);
    expect(t.title.hidden).toBe(true);
    // The same picture, sent with every change of the scene, does not start again.
    t.view.update(t.scene('harbour', 'The harbour'));
    expect(t.title.hidden).toBe(true);
    expect(t.panel.children).toHaveLength(1);
  });

  it('fades from one picture into the next, and back to the map', () => {
    const t = setup();
    t.images.set('a', decodedImage(1600, 900)).set('b', decodedImage(1600, 900));
    t.view.update(t.scene('a'));
    t.view.update(t.scene('b'));
    expect(t.panel.children).toHaveLength(2);
    vi.advanceTimersByTime(PICTURE_FADE_MS + 100);
    expect(t.panel.children).toHaveLength(1);
    t.view.update(t.scene(null));
    // The map is drawn again at once, under the picture that goes.
    expect(t.covers).toEqual([true, false]);
    expect(t.panel.hidden).toBe(false);
    vi.advanceTimersByTime(PICTURE_FADE_MS);
    expect(t.panel.hidden).toBe(true);
    expect(t.panel.children).toHaveLength(0);
    t.view.update(t.scene('a'));
    expect(t.panel.hidden).toBe(false);
  });

  it('shown again while the last one goes, it stays', () => {
    const t = setup();
    t.images.set('a', decodedImage(1600, 900));
    t.view.update(t.scene('a'));
    t.view.update(null);
    t.view.update(t.scene('a'));
    vi.advanceTimersByTime(PICTURE_FADE_MS * 2);
    expect(t.panel.hidden).toBe(false);
    expect(t.panel.children).toHaveLength(1);
    expect(t.covers).toEqual([true, false, true]);
  });

  it("stands the heroes along its foot: bars as on their tokens, down under a skull, one's own a button to the sheet", () => {
    const t = setup();
    t.images.set('a', decodedImage(1600, 900));
    const bar = { color: '#22c55e', share: 0.5, spent: false };
    const anna = portrait('anna', { name: 'Anna', ring: '#3366ff', resources: [bar, { ...bar, share: 1, bar: false as const }] });
    const ben = portrait('ben', { name: 'Ben', downed: true });
    t.view.setOwn(['anna']);
    t.view.update(t.scene('a', '', [anna, ben]));
    const items = [...t.heroes.children] as HTMLElement[];
    expect(items.map((item) => item.querySelector('.hero-name')!.textContent)).toEqual(['Anna', 'Ben']);
    expect(items.map((item) => item.classList.contains('is-down'))).toEqual([false, true]);
    expect(items[0]!.querySelectorAll('.hero-bars i')).toHaveLength(1);
    items[0]!.querySelector('button')!.click();
    expect(t.onOwnHero).toHaveBeenCalledOnce();
    expect(items[1]!.querySelector('button')).toBeNull();
    // Another token is the player's now.
    t.view.setOwn(['ben']);
    expect([...t.heroes.children].map((item) => item.querySelector('button') !== null)).toEqual([false, true]);
    t.view.update(t.scene('a', '', [ben]));
    expect(t.heroes.children).toHaveLength(1);
  });

  it('never reads a name as markup', () => {
    const t = setup();
    t.images.set('a', decodedImage(10, 10));
    t.view.update(t.scene('a', '<img src=x>', [portrait('x', { name: '<b>x</b>' })]));
    expect(t.title.children).toHaveLength(0);
    expect(t.heroes.querySelector('b')).toBeNull();
  });
});

describe('an entrance', () => {
  const setup = () => {
    const images = new Map<string, DecodedImage>();
    const parts = { panel: make('div'), art: make('canvas'), name: make('p'), line: make('p') };
    const view = new EntranceView({ ...parts, images: (id) => images.get(id) ?? null });
    const king = (overrides: Partial<PlayerEntrance> = {}): PlayerEntrance => ({ id: 1, asset: 'king', name: 'The Rat King', line: '', ring: '#a855f7', ...overrides });
    return { view, images, king, ...parts };
  };

  it('plays once its art has come, then goes by itself, and plays again only when asked again', () => {
    const t = setup();
    t.view.update(t.king());
    expect(t.panel.hidden).toBe(true);
    t.images.set('king', decodedImage(800, 1200));
    t.view.refresh();
    expect(t.panel.hidden).toBe(false);
    expect([t.name.textContent, t.line.hidden, t.art.hidden]).toEqual(['The Rat King', true, false]);
    // Framed art fills its circle: a square of its shorter side.
    expect([t.art.width, t.art.height]).toEqual([800, 800]);
    vi.advanceTimersByTime(ENTRANCE_MS + ENTRANCE_LEAVE_MS);
    expect(t.panel.hidden).toBe(true);
    t.view.update(t.king());
    expect(t.panel.hidden).toBe(true);
    t.view.update(t.king({ id: 2, line: 'Lord of the drains' }));
    expect([t.panel.hidden, t.line.textContent]).toEqual([false, 'Lord of the drains']);
    t.panel.click();
  });

  it('begins without art that takes too long, and not at all when it is taken back', () => {
    const t = setup();
    t.view.update(t.king({ asset: null }));
    vi.advanceTimersByTime(ENTRANCE_WAIT_MS);
    expect([t.panel.hidden, t.art.hidden]).toEqual([false, true]);
    // The art arrives after all.
    t.images.set('king', decodedImage(400, 400));
    t.view.update(t.king());
    expect(t.art.hidden).toBe(false);
    t.panel.click();
    const other = setup();
    other.view.update(other.king());
    other.view.update(null);
    vi.advanceTimersByTime(ENTRANCE_WAIT_MS * 2);
    expect(other.panel.hidden).toBe(true);
  });

  it('ends for a player who taps it or presses Escape', () => {
    const t = setup();
    t.images.set('king', decodedImage(400, 400));
    t.view.update(t.king());
    t.panel.click();
    vi.advanceTimersByTime(ENTRANCE_LEAVE_MS);
    expect(t.panel.hidden).toBe(true);
    t.view.update(t.king({ id: 2, ring: null }));
    expect(t.art.classList.contains('is-framed')).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    vi.advanceTimersByTime(ENTRANCE_LEAVE_MS);
    expect(t.panel.hidden).toBe(true);
  });
});
