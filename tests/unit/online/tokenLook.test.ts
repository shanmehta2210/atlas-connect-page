import { describe, expect, it } from 'vitest';
import { ringPicture, withRingPictures } from '../../../src/app/online/assets/ringPictures';
import { sceneAssetIds } from '../../../src/app/online/assets/assetIds';
import { isTokenLook, lookAssetIds, projectLook, type GivenDress, type PlayerTokenLook } from '../../../src/app/online/scene/tokenLook';
import type { ImageFiles } from '../../../src/app/online/scene/sceneContracts';
import { createTokensLayer } from '../../../src/app/online/view/layers/tokensLayer';
import { dressParts } from '../../../src/app/online/view/tokenDress';
import { libraryLookup, lookOf, RingBook, ringsOf, type AtlasRings } from '../../../src/connect/stockLooks';
import { decodedImage, frame, RecordingSurface } from './recordingSurface';
import { playerScene, playerToken } from './sceneFixtures';

const id = (letter: string): string => letter.repeat(43);
const webp = (text: string): string => `data:image/webp;base64,${btoa(text)}`;
const stone = { id: 'atlas:iron', builtIn: true, picture: webp('stone'), opening: { x: 0, y: -0.048, radius: 0.715 }, aspect: 1, span: 1, colouring: 'recolour' };
const oak = { id: 'atlas:oak', builtIn: true, picture: webp('oak'), opening: { x: 0, y: 0, radius: 0.82 }, aspect: 1, span: 1, colouring: 'recolour' };
const thorns = { id: 'ring-7', builtIn: false, picture: 'app://vault/rings/thorns.png?17', shape: 'app://vault/rings/thorns-shape.png', background: 'app://vault/rings/back.webp', opening: { x: 0.1, y: 0, radius: 0.6, reach: 0.9 }, aspect: 1.2, span: 1.5, colouring: 'none' };

function book(standard: string | null = 'atlas:iron'): RingBook {
  const rings: AtlasRings = { list: () => [stone, oak, thorns], defaultId: () => standard, onChange: () => () => undefined };
  return new RingBook(rings);
}

describe("a token's look on the GM's side", () => {
  it('tells a token dressed as ever by its ring alone', () => {
    expect(lookOf({ showRing: true }, null, book())).toEqual({ ring: '#ffffff', dress: null });
    expect(lookOf({ ringColor: '#E93147' }, null, book())).toEqual({ ring: '#e93147', dress: null });
    expect(lookOf({ showRing: false }, null, book())).toEqual({ ring: null, dress: null });
  });

  it('takes the ring of the token, then of its library token, then the default', () => {
    const worn = (token: object, library: object | null, standard?: string | null): string | null | undefined => lookOf(token, library, book(standard))?.dress?.ring?.picture;
    expect(worn({ look: { ring: 'atlas:oak' } }, { look: { ring: 'ring-7' } })).toBe(ringPicture(oak.picture));
    expect(worn({}, { look: { ring: 'ring-7' } })).toBe(ringPicture(thorns.picture));
    expect(worn({}, null, 'atlas:oak')).toBe(ringPicture(oak.picture));
    // A ring that is gone shows as the default.
    expect(worn({ look: { ring: 'gone' } }, null, 'atlas:oak')).toBe(ringPicture(oak.picture));
    expect(lookOf({ look: { ring: null } }, { look: { ring: 'ring-7' } }, book())).toEqual({ ring: null, dress: null });
    expect(lookOf({}, { showRing: false }, book('atlas:oak'))?.ring).toBeNull();
    // The library token's look wins over the token's old switch, as in Atlas.
    expect(lookOf({ showRing: false }, { look: { ring: 'atlas:oak' } }, book())?.ring).toBe('#ffffff');
  });

  it('reads the background, the art, what reaches over the ring and the effects', () => {
    const dress = (look: object): GivenDress | null | undefined => lookOf({ look }, null, book())?.dress;
    expect(dress({ background: { colour: '#112233' } })?.back).toEqual({ color: '#112233' });
    expect(dress({ background: { gradient: ['#112233', '#445566'] } })?.back).toEqual({ colors: ['#112233', '#445566'] });
    expect(dress({ background: { picture: 'Art/sky.webp' } })?.back).toEqual({ picture: 'Art/sky.webp' });
    expect(dress({ ring: 'ring-7' })?.back).toEqual({ picture: ringPicture(thorns.background) });
    expect(dress({ ring: 'ring-7', background: null })?.back).toBeNull();
    expect(dress({ ring: 'ring-7', background: { picture: 'atlas:vellum', vellum: true, auto: true } })?.back).toEqual({ picture: ringPicture(thorns.background) });
    expect(dress({ art: { picture: 'Art/whole.webp', scale: 9, x: 0.1, y: -0.2 } })?.art).toEqual({ picture: 'Art/whole.webp', scale: 3, x: 0.1, y: -0.2 });
    // A place without a picture counts for nothing, as in Atlas.
    expect(dress({ art: { picture: null, scale: 2, x: 0, y: 0 } })).toBeNull();
    expect(dress({ over: 'top' })?.over).toEqual({ at: 0, width: 180 });
    expect(dress({ over: { at: -30, width: 355, erasures: [[5, 1, 2]] } })?.over).toEqual({ at: 330, width: 360, erased: [[5, 1, 2]] });
    expect(dress({ ring: null, over: 'top' })).toBeNull();
    expect(dress({ effects: [{ picture: 'Art/glow.webp', span: 2, at: 'front', tint: true }] })?.effects).toEqual([{ picture: 'Art/glow.webp', span: 2, front: true, dyed: true }]);
  });

  it('dyes the stone as it is, other rings over their greys, and none that keeps its colours', () => {
    const dye = (ring: string): unknown => lookOf({ look: { ring, background: { colour: '#112233' } } }, null, book())?.dress?.ring?.dye;
    expect([dye('atlas:iron'), dye('atlas:oak'), dye('ring-7')]).toEqual(['tint', 'grey', null]);
  });

  it('finds the library token by id, or by its art without one', () => {
    const [a, b] = [{ id: 'a', imagePath: 'x.png' }, { id: 'b', imagePath: 'y.png' }];
    const find = libraryLookup([a, b]);
    expect([find({ assetId: 'b', imagePath: 'x.png' }), find({ imagePath: 'x.png' }), find({ assetId: 'gone', imagePath: 'x.png' })]).toEqual([b, a, null]);
  });

  it('finds no rings on an older Atlas', () => {
    expect([ringsOf(null), ringsOf({ api: { apiVersion: { major: 0, minor: 3 } } })]).toEqual([null, null]);
  });
});

describe('the pictures of rings as files to send', () => {
  const none: ImageFiles = { stat: () => null, read: () => Promise.reject(new Error('none')) };

  it('names a picture by its kind, and gives what is in its address', async () => {
    const name = ringPicture(oak.picture)!;
    expect(name).toMatch(/^atlas-ring:\d+\.webp$/);
    expect(ringPicture(oak.picture)).toBe(name);
    expect(ringPicture(thorns.picture)).toMatch(/\.png$/);
    expect([ringPicture('data:text/html;base64,AAAA'), ringPicture('app://vault/note.md'), ringPicture(undefined)]).toEqual([null, null, null]);
    const files = withRingPictures(none);
    expect(files.stat(name)).toMatchObject({ mtime: 0 });
    expect(new TextDecoder().decode(await files.read(name))).toBe('oak');
    expect(files.stat('atlas-ring:999999.webp')).toBeNull();
    expect(files.stat('Art/a.png')).toBeNull();
  });
});

describe('a look on the wire', () => {
  const given: GivenDress = {
    ring: { picture: 'r', shape: 's', x: 0.1, y: 0, radius: 0.6, span: 1.5, aspect: 1.2, builtIn: false, dye: 'grey' },
    back: { picture: 'b' }, art: { picture: 'a', scale: 1.2, x: 0, y: 0.1 }, over: { at: 0, width: 180 }, effects: [{ picture: 'e', span: 2, front: true, dyed: false }],
  };
  const known: Record<string, string> = { r: id('1'), s: id('2'), b: id('3'), a: id('4'), e: id('5') };

  it('carries fingerprints only, each among the pictures the player loads', () => {
    const look = projectLook(given, { idFor: (path) => known[path ?? ''] ?? null })!;
    expect(look).toEqual({
      ring: { image: id('1'), shape: id('2'), x: 0.1, y: 0, radius: 0.6, span: 1.5, aspect: 1.2, dye: 'grey' },
      back: { image: id('3') }, art: { image: id('4'), scale: 1.2, x: 0, y: 0.1 }, over: { at: 0, width: 180 }, effects: [{ image: id('5'), span: 2, front: true }],
    });
    expect(isTokenLook(look)).toBe(true);
    expect(lookAssetIds(look)).toEqual([id('1'), id('2'), id('3'), id('4'), id('5')]);
    expect(sceneAssetIds(playerScene({ tokens: { t1: playerToken({ look }) } }))).toEqual(expect.arrayContaining(lookAssetIds(look)));
    // Nothing is known yet: only what needs no picture goes.
    expect(projectLook(given, { idFor: () => null })).toEqual({ over: { at: 0, width: 180 } });
    expect(projectLook(null, { idFor: () => null })).toBeNull();
  });

  it('refuses what no GM of ours sends', () => {
    const ring = { image: id('1'), x: 0, y: 0, radius: 0.8, span: 1, aspect: 1 };
    const wrong: unknown[] = [null, [], { ring: { ...ring, image: 'https://elsewhere' } }, { ring: { ...ring, span: 90 } }, { ring: { ...ring, dye: 'red' } }, { back: { color: 'red' } },
      { back: {} }, { art: { image: id('1'), scale: 99, x: 0, y: 0 } }, { art: { scale: 1, x: 0, y: 0 } }, { over: { at: 0, width: Infinity } }, { over: { at: 0, width: 90, erased: [[1, 2]] } }, { over: { at: 0, width: 90, erased: [Array(9001).fill(1)] } },
      { effects: Array(5).fill({ image: id('1'), span: 1 }) }];
    expect(wrong.map(isTokenLook)).toEqual(wrong.map(() => false));
    expect(isTokenLook({ ring })).toBe(true);
  });
});

describe('a dressed token on the players\' map', () => {
  const [art, ringArt, shapeArt] = [decodedImage(200, 100), decodedImage(256, 256), decodedImage(256, 256)];
  const pictures: Record<string, typeof art> = { 'asset-1': art, [id('1')]: ringArt, [id('2')]: shapeArt };
  const ring = { image: id('1'), x: 0, y: 0, radius: 0.82, span: 1, aspect: 1, builtIn: true as const, dye: 'grey' as const };
  const draw = (look: PlayerTokenLook, token: Partial<Parameters<typeof playerToken>[0]> = {}, images = pictures): RecordingSurface => {
    const surface = new RecordingSurface();
    createTokensLayer().draw(surface, frame({ ...playerScene({ tokens: { t1: playerToken({ look, ...token }) } }), initiative: null }, { images: (asset) => images[asset ?? ''] ?? null }));
    return surface;
  };

  it("draws the ring the token wears where Atlas's stone ring would lie, in the token's colour", () => {
    const surface = draw({ ring }, { ring: '#e93147' });
    expect(surface.ops('tokenRing')).toEqual([]);
    expect(surface.ops('dyed')).toEqual([{ op: 'dyed', image: ringArt.image, color: '#e93147', grey: true }]);
    expect(surface.ops('image').map(({ x, y, width, height, clip, look }) => ({ x, y, width, height, clip, square: look?.square }))).toEqual([
      { x: -31, y: -31, width: 62, height: 62, clip: { x: 0, y: 0, radius: 31 }, square: true },
      { x: -35, y: -35, width: 70, height: 70, clip: null, square: undefined },
    ]);
    expect(surface.ops('glassDome')).toEqual([{ op: 'glassDome', x: 100, y: 100, size: 62 }]);
  });

  it('shows the stone ring until the picture of the ring has come', () => {
    expect(draw({ ring }, {}, { 'asset-1': art }).ops('tokenRing')).toEqual([{ op: 'tokenRing', x: 0, y: 0, diameter: 70, artSize: 62, color: '#ffffff' }]);
  });

  it('lays a colour behind the art, and the art over the ring without the glass', () => {
    const surface = draw({ ring, back: { color: '#112233' }, over: { at: 0, width: 180 } });
    expect(surface.ops('circle')[0]).toMatchObject({ x: 0, y: 0, radius: 31, style: { fill: '#112233' } });
    expect(surface.ops('cut')).toHaveLength(1);
    expect(surface.ops('glassDome')).toEqual([]);
    const order = surface.calls.map(({ op }) => op);
    expect(order.lastIndexOf('image')).toBeGreaterThan(order.indexOf('cut'));
  });

  it('cuts the art to an opening that is no circle', () => {
    const surface = draw({ ring: { image: id('1'), shape: id('2'), x: 0, y: 0, radius: 0.6, reach: 0.9, span: 1.5, aspect: 1.2 } });
    expect(surface.ops('cut')[0]).toMatchObject({ source: art.image, mask: { image: shapeArt.image }, frame: { x: -52.5, y: -63, width: 105, height: 126 }, options: { square: true, moving: false } });
  });

  it('shows a picture of its own whole and where it was put, or the token\'s art while that has not come', () => {
    const look = { ring, art: { image: id('2'), scale: 1.5, x: 0.1, y: 0 } };
    expect(draw(look).ops('image')[0]).toMatchObject({ image: shapeArt.image, x: -45.5, y: -52.5, width: 105, height: 105, clip: { radius: 31 } });
    expect(draw(look, {}, { 'asset-1': art, [id('1')]: ringArt }).ops('image')[0]).toMatchObject({ image: art.image, width: 62 });
  });

  it('greys all of a downed token', () => {
    const surface = draw({ ring }, { downed: true });
    expect(surface.ops('image').filter(({ look }) => look?.lifeless)).toHaveLength(2);
  });

  it('scales the ring with the map, not the art in it', () => {
    const boxes = (ringScale: number): number[] => dressParts({ ring }, true, { width: 1, height: 1 }, { diameter: 62, stroke: 4, ringScale }).map(({ box }) => box.width);
    expect([boxes(1), boxes(1.5)]).toEqual([[62, 70], [62, 105]]);
  });
});
