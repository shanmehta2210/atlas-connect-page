/** What someone at the table with a changed page could send, and what a changed GM could send a player's page: each does no more than an honest message. */
import { describe, expect, it, vi } from 'vitest';
import { readExtra, spellToMeasure } from '../../../packages/atlas-host/src/spellMeasure';
import { rolledDice, type CardPlay } from '../../../packages/atlas-host/src/sheets/cardPlay';
import { safeCss } from '../../../packages/atlas-host/src/sheets/sheetCards';
import { SharedReads } from '../../../src/app/online/assets/SharedReads';
import { sameName } from '../../../src/app/online/gmSessionEntries';
import { parseJoinFragment, sessionKeyName } from '../../../src/app/online/joinLink';
import { projectMeasures } from '../../../src/app/online/scene/projectMeasures';
import { readRanges } from '../../../src/app/online/scene/sceneRanges';
import { isPlayerMeasure } from '../../../src/app/online/scene/sceneValidation';
import { formatShareRule, namableInRule, parseShareRule } from '../../../src/app/online/sharing/model/shareRule';
import { addPush, shareSessionStore } from '../../../src/app/online/sharing/shareSessionStore';
import { Inbox } from '../../../src/app/online/transport/peerLink';
import { styleGrid } from '../../../src/app/online/view/layers/gridStyle';
import { MAX_BEAM_WORK, rasterBeam } from '../../../src/app/online/view/tools/laserRaster';
import { renderNoteMarkdown } from '../../../online-client/noteMarkdown.mts';
import { ANA, measureWorld } from './measureWorld';

const everyone = { closed: false, seen: () => true } as never;

describe('a spell', () => {
  const add = { shape: 'cylinder', from: 'point', at: { x: 1000, y: 1000, h: 0 }, yaw: 0, pitch: 0, roll: 0, size: 50, length: 100, angle: 1 } as const;
  const cast = (extra: object) => ({ v: 1, type: 'map-spell', sceneId: 's1', add, ...extra }) as never;

  it('that reads back as none is not kept: nobody could take it off', () => {
    const w = measureWorld();
    w.send(ANA, cast({ add: { ...add, length: 5e-324 } }));
    expect(w.list()).toEqual([]);
  });

  it("with words too long for a player's page goes out without them, and the GM's clear takes it off", () => {
    const w = measureWorld();
    const odd = '\u0001';
    w.send(ANA, cast({ name: 'x', about: { line: odd.repeat(120), properties: Array.from({ length: 10 }, () => [odd.repeat(30), odd.repeat(120)]), text: odd.repeat(600) } }));
    expect(w.list()).toHaveLength(1);
    const sent = Object.values(projectMeasures(w.measures, everyone));
    expect(sent).toHaveLength(1);
    expect(sent.every((measure) => isPlayerMeasure(measure))).toBe(true);
    expect(w.host.hasAny()).toBe(true);
    w.host.clear();
    expect(w.list()).toEqual([]);
  });

  it('kept by an older version in that way is cleared too', () => {
    const w = measureWorld();
    w.measures.old = { id: 'old', kind: 'measure', ...spellToMeasure({ ...add, length: 5e-324 } as never, { owner: 'p1', by: 'Ana', color: '#ff0000' }) } as never;
    expect(readExtra(w.measures.old as never)).not.toBeNull();
    expect(w.host.hasAny()).toBe(true);
    w.host.clear();
    expect(w.list()).toEqual([]);
  });
});

describe('asking for a picture and cancelling, over and over', () => {
  it('reads the file once', async () => {
    let finish: (file: null) => void = () => undefined;
    const read = vi.fn(() => new Promise<null>((resolve) => { finish = resolve; }));
    const reads = new SharedReads(read);
    for (let i = 0; i < 100; i++) { reads.hold('map'); void reads.file('map'); reads.release('map'); }
    expect(read).toHaveBeenCalledTimes(1);
    finish(null);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    // Asked for later, it is read (and checked) again.
    reads.hold('map');
    void reads.file('map');
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('names', () => {
  it('that only look different are the same', () => {
    expect(sameName('Anna', 'ＡＮＮＡ')).toBe(true);
    expect(sameName('Anna', 'Hanna')).toBe(false);
  });

  it('that a sharing rule would read as something else cannot go into one', () => {
    for (const name of ['Anna, the Bold', 'public', 'Private', 'only', 'except Anna', 'only: x', '']) expect(namableInRule(name), name).toBe(false);
    for (const name of ['Anna', 'Onlyfan of dice', 'Anna the Bold']) {
      expect(namableInRule(name), name).toBe(true);
      expect(parseShareRule(formatShareRule({ everyone: true, people: [], except: [name] })).except).toEqual([name]);
    }
  });
});

describe('requests to share', () => {
  it('of one person wait three at a time', () => {
    shareSessionStore.setState({ pushes: [] });
    addPush({ from: 'ben', item: 'one', kind: 'note', title: 'One' } as never);
    for (let i = 0; i < 40; i++) addPush({ from: 'ana', item: `i${i}`, kind: 'note', title: `N${i}` } as never);
    expect(shareSessionStore.getState().pushes.map((push) => push.item)).toEqual(['i39', 'i38', 'i37', 'one']);
    shareSessionStore.setState({ pushes: [] });
  });
});

describe('before anybody listens', () => {
  it('a connection keeps only so much', () => {
    const inbox = new Inbox();
    for (let i = 0; i < 64; i++) inbox.push('control', 'x'.repeat(200_000));
    const got: unknown[] = [];
    inbox.subscribe((_channel, data) => got.push(data));
    expect(got).toHaveLength(2);
  });
});

describe('a link', () => {
  it("to the same table through another server never gets the key of the real one", () => {
    const signal = btoa(JSON.stringify({ host: 'evil.example', port: 443, secure: true, path: '/', key: 'peerjs' })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const real = parseJoinFragment('#id=abc123')!;
    const other = parseJoinFragment(`#id=abc123&signal=${signal}`)!;
    expect(sessionKeyName(real)).toBe('abc123');
    expect(sessionKeyName(other)).not.toBe('abc123');
    expect(sessionKeyName(other)).toContain('evil.example');
  });
});

describe("a card's styles", () => {
  const fetches = /https?:/;
  it('fetch nothing, whatever hides an address in them', () => {
    for (const css of [
      'a{color:"\n;background:u\\72l(https://x.example/a);x:"}',
      'a{/*"*/background:u\\72l(https://x.example/a)/*"*/}',
      "a{/*'*/background:u\\000072l(https://x.example/a)/*'*/}",
      'a{background:image-set("https://x.example/a" 1x)}', 'a{background:-webkit-image-set("https://x.example/a" 1x)}',
      'a{background:image("https://x.example/a")}', 'a{background:src("https://x.example/a")}',
      'a{background:url(https://x.example/a', 'a{background:url( "https://x.example/a" )}', "a{background:url('https://x.example/)a')}",
    ]) {
      const kept = safeCss(css);
      // What is left names no function that fetches.
      expect(/(?:url|image-set|image|src)\s*\(/i.test(kept) && fetches.test(kept), css).toBe(false);
      expect(kept, css).not.toMatch(/\\7|\\0/);
    }
    expect(safeCss('a{background:url("data:image/png;base64,AAAA")}')).toBe('a{background:url("data:image/png;base64,AAAA")}');
    expect(safeCss('a::before{content:"\\201C"}')).toBe('a::before{content:"\\201C"}');
  });

  it('are read through once, however they are written', () => {
    for (const part of ['url(', 'url( ', '"\\"', "'", '/*', '\\7', '@import', 'image-set ']) {
      const css = part.repeat(96_000 / part.length);
      const start = performance.now();
      safeCss(css);
      expect(performance.now() - start, part).toBeLessThan(1000);
    }
  });
});

describe('a note', () => {
  it('with a heading of nothing but spaces is read at once', () => {
    const start = performance.now();
    const drawn = document.createElement('div');
    renderNoteMarkdown(`# a${' '.repeat(20_000)}b\n## Two ##\n# Three #1`, drawn);
    expect(performance.now() - start).toBeLessThan(500);
    expect([...drawn.childNodes].map((node) => node.textContent)).toEqual(expect.arrayContaining(['Two', 'Three #1']));
  });
});

describe('what costs a page too much', () => {
  it('a laser all over the place is worked out at fewer pixels, or without its glow', () => {
    const zigzag = (n: number, wide: number) => Array.from({ length: n }, (_, i) => ({ x: i % 2 ? wide : 0, y: (i * wide) / n, life: 1 }));
    const look = { color: '#ff0059', halfWidth: 60, bodyShare: 0.3, pointer: null };
    expect(rasterBeam(zigzag(400, 900) as never, null, look, 1)).toBeNull();
    const start = performance.now();
    const some = rasterBeam(zigzag(8, 300) as never, null, look, 1)!;
    expect(performance.now() - start).toBeLessThan(500);
    // It covers the same place on the map.
    expect(some.width).toBeGreaterThan(400);
    expect(some.image.width).toBeLessThan(some.width);
    expect(MAX_BEAM_WORK).toBeLessThanOrEqual(1_000_000);
  });

  it('a range round something wider than any token is none', () => {
    const ranges = (size: number) => readRanges({ rings: { at: { x: 0, y: 0, size }, rings: [{ reach: 1, label: 'a' }] } });
    expect(ranges(100)).not.toBeNull();
    expect(ranges(1000)?.rings).toBeUndefined();
  });

  it('a dotted grid of a million crossings is drawn as lines', () => {
    const segments = [...Array.from({ length: 1000 }, (_, x) => [{ x, y: 0 }, { x, y: 999 }]), ...Array.from({ length: 1000 }, (_, y) => [{ x: 0, y }, { x: 999, y }])];
    const drawn = styleGrid({ segments, hexes: [] } as never, { lineType: 'dotted', size: 1 } as never, 1, 3);
    expect([drawn.markers.length, drawn.strokes.length]).toEqual([0, 2000]);
  });
});

describe('dice bought with Hope', () => {
  it('are as many as were paid for', () => {
    const play = { duality: true, tracks: [{ key: 'hope', label: 'Hope', max: 6, counts: 'down', of: 'hope' }], bonuses: [], uses: [{ id: 'storm', name: 'Storm', cost: [{ of: 'hope', amount: 3, any: true }], gain: [], damage: { dice: '1d6', times: 'spent', type: 'magic' } }] } as unknown as CardPlay;
    expect(rolledDice(play, play.uses[0]!, { marks: { hope: 6 } }, { amount: 3 })).toMatchObject({ count: 3, sides: 6 });
  });
});
