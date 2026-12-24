import { describe, expect, it, vi } from 'vitest';
import { windowFonts } from '../../../src/app/online/atlas/windowFonts';
import type { SessionHandler, SessionPlayer } from '../../../src/app/online/GmSession';
import { decodeControl, encodeControl, type ControlMessage } from '../../../src/app/online/protocol';
import { FontHost } from '../../../src/app/online/tools/FontHost';
import type { PlayerScene } from '../../../src/app/online/scene/sceneTypes';
import { familiesOf, firstFamily } from '../../../src/app/online/tools/textFonts';
import { TextFonts } from '../../../online-client/textFonts.mts';

const ANA = { playerId: 'p1', name: 'Ana' } as SessionPlayer;

function rule(fields: Record<string, string>): unknown {
  return { style: { getPropertyValue: (name: string) => fields[name] ?? '' } };
}
const DOC = {
  styleSheets: [
    { get cssRules(): never { throw new Error('from elsewhere'); } },
    { cssRules: [
      { selectorText: '.x' },
      rule({ 'font-family': '"Tale Hand"', src: 'url("data:font/ttf;base64,AAEC") format("truetype")', 'font-weight': '400', 'font-style': 'normal' }),
      rule({ 'font-family': 'Tale Hand', src: 'url(data:font/woff2;base64,AwQF) format("woff2")', 'font-weight': '200 800' }),
      rule({ 'font-family': 'Far Away', src: 'url(https://example.com/far.woff2)' }),
    ] },
  ],
} as unknown as Document;

const written = (...families: string[]): PlayerScene => ({ texts: Object.fromEntries(families.map((fontFamily, index) => [`t${index}`, { fontFamily }])) }) as unknown as PlayerScene;

describe('the fonts of the GM\'s map texts', () => {
  it('are asked for once each, and again only when no answer came for a while, a few times', () => {
    const asked: string[] = [];
    let now = 0;
    const fonts = new TextFonts({ ask: (family) => { asked.push(family); return true; }, changed: () => undefined, now: () => now });
    fonts.want(null);
    fonts.want(written('Tale Hand', 'serif'));
    fonts.want(written('Tale Hand', 'Far Away'));
    expect(asked).toEqual(['Tale Hand', 'Far Away']);
    for (let i = 0; i < 10; i++) { now += 20_000; fonts.want(written('Tale Hand')); }
    expect(asked).toEqual(['Tale Hand', 'Far Away', 'Tale Hand', 'Tale Hand']);
  });

  it('takes only what was asked for, and no more of it than a family has', async () => {
    const made: string[] = [];
    vi.stubGlobal('FontFace', class { constructor(readonly family: string) { made.push(family); } load(): Promise<unknown> { return Promise.resolve(this); } });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { add: () => undefined } });
    const fonts = new TextFonts({ ask: () => true, changed: () => undefined });
    await fonts.take({ family: 'system-ui', data: 'AAEC' });
    expect(made).toEqual([]);
    fonts.want(written('Tale Hand'));
    for (let i = 0; i < 100; i++) await fonts.take({ family: 'Tale Hand', data: 'AAEC' });
    expect(made.length).toBeLessThanOrEqual(12);
    vi.unstubAllGlobals();
  });

  it('reads which fonts a scene needs, and asks for none every browser has', () => {
    expect([firstFamily('"Tale Hand", serif'), firstFamily('Tale Hand'), firstFamily('sans-serif'), firstFamily('')]).toEqual(['Tale Hand', 'Tale Hand', null, null]);
    expect([...familiesOf({ a: { fontFamily: 'Tale Hand' }, b: { fontFamily: "'Tale Hand'" }, c: { fontFamily: 'serif' } })]).toEqual(['Tale Hand']);
  });

  it('finds the faces the window\'s own style sheets carry, and none that is only an address', () => {
    expect(windowFonts(DOC, 'Tale Hand')).toEqual([
      { family: 'Tale Hand', data: 'AAEC', weight: '400', style: 'normal' }, { family: 'Tale Hand', data: 'AwQF', weight: '200 800' },
    ]);
    expect([windowFonts(DOC, 'Far Away'), windowFonts(DOC, 'Nobody')]).toEqual([[], []]);
  });

  it('answers the player who asks, a few times in a while', () => {
    let handler: SessionHandler | null = null;
    const sent: Array<[string, ControlMessage]> = [];
    const host = new FontHost({
      session: { use: (given: SessionHandler) => { handler = given; return () => { handler = null; }; }, send: (to: string, message: ControlMessage) => { sent.push([to, message]); } } as never,
      faces: (family) => windowFonts(DOC, family), now: () => 1000,
    });
    host.start();
    const ask = (family: string): void => { handler?.onMessage?.(ANA, { v: 1, type: 'font-request', family }); };
    ask('Tale Hand');
    ask('Nobody');
    expect(sent.map(([to, message]) => [to, (message as { data?: string }).data])).toEqual([['p1', 'AAEC'], ['p1', 'AwQF']]);
    for (let i = 0; i < 20; i++) ask('Tale Hand');
    expect(sent.length).toBe(2 + 6 * 2);
    host.stop();
    expect(handler).toBeNull();
  });

  it('travels as messages of which only sound ones are read', () => {
    const kind = (message: object): string => decodeControl(encodeControl({ v: 1, ...message } as never)).kind;
    expect([kind({ type: 'font-request', family: 'Tale Hand' }), kind({ type: 'font-request', family: '' })]).toEqual(['message', 'invalid']);
    expect(kind({ type: 'font', family: 'Tale Hand', data: 'AAEC', weight: '200 800', style: 'italic' })).toBe('message');
    expect([kind({ type: 'font', family: 'Tale Hand', data: 'not base64!' }), kind({ type: 'font', family: 'T', data: 'AAEC', weight: '1;x' })]).toEqual(['invalid', 'invalid']);
  });
});
