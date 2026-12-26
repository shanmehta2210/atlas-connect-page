import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GmSession, type SessionPlayer } from '../../../src/app/online/GmSession';
import { eyesOf, playersOnly } from '../../../src/app/online/gmSessionTypes';
import { TokenControl } from '../../../src/app/online/control/TokenControl';
import { SceneAssignments } from '../../../src/app/online/split/SceneAssignments';
import { decodeControl, encodeControl, type ControlMessage } from '../../../src/app/online/protocol';
import { FUSION_PROTOCOL } from '../../../src/app/online/scene/boardTypes';
import { PaneFrame, paneAddress, PAGE_ANSWER_MS } from '../../../src/app/online/players-view/paneFrame';
import { lineText } from '../../../src/app/online/players-view/PlayersView';
import { CONNECT_BUILD } from '../../../src/app/online/pageBuild';
import { OBSIDIAN_ORIGIN, PANE_PORT, PANE_READY, paneClient, PaneLink } from '../../../src/app/online/transport/paneLink';
import { wayOf } from '../../../src/app/online/transport/peerLink';
import type { Channel, HostTransport, PeerLink } from '../../../src/app/online/transport/types';
import { MemoryLink } from '../../fake/MemoryTransport';

const pair = (): [MemoryLink, MemoryLink] => {
  const [gm, page] = [new MemoryLink('page'), new MemoryLink('gm')];
  gm.peer = page;
  page.peer = gm;
  return [gm, page];
};
/** Everything an end hears on its control channel. */
const heard = (link: PeerLink): ControlMessage[] => {
  const messages: ControlMessage[] = [];
  link.onMessage((channel, data) => {
    const decoded = channel === 'control' ? decodeControl(data) : null;
    if (decoded?.kind === 'message') messages.push(decoded.message);
  });
  return messages;
};
const join = (name: string, playerKey = `key-of-${name}-long-enough`): string => encodeControl({ v: 1, type: 'join', fusion: FUSION_PROTOCOL, name, playerKey, client: { kind: 'web', version: '1' } } as ControlMessage);

function table() {
  let connect: (link: PeerLink) => void = () => undefined;
  const transport: HostTransport = { id: 'host', onConnection: (cb) => { connect = cb; return () => undefined; }, onError: () => () => undefined, close: () => undefined };
  const asked: string[] = [];
  let players: SessionPlayer[] = [];
  const session: GmSession = new GmSession(transport, {
    title: 'Table', onJoinRequest: (player) => { asked.push(player.name); session.allow(player.playerId); }, onRequestClosed: () => undefined, onPlayersChanged: (now) => { players = now; },
  });
  session.start();
  const enter = (name: string, said = join(name)): { page: MemoryLink; hears: ControlMessage[]; id: string } => {
    const [gm, page] = pair();
    const hears = heard(page);
    connect(gm);
    page.send('control', said);
    return { page, hears, id: session.getPlayers().find((player) => player.name === name)!.playerId };
  };
  const look = (as: string | null = null): { page: MemoryLink; hears: ControlMessage[] } => {
    const [gm, page] = pair();
    const hears = heard(page);
    session.watch(gm, as);
    page.send('control', join('GM'));
    return { page, hears };
  };
  return { session, asked, enter, look, players: () => players };
}

describe("the GM's own look at what players see", () => {
  it('is let in without being asked about, counted, or told to anyone', () => {
    const { session, asked, enter, look } = table();
    const admitted = vi.fn();
    session.use({ onAdmitted: admitted });
    const { hears } = look();
    const ada = enter('Ada');
    expect(asked).toEqual(['Ada']);
    expect(hears[0]).toMatchObject({ type: 'admitted', session: { title: 'Table' } });
    expect(admitted).toHaveBeenCalledWith(expect.objectContaining({ watcher: true }));
    // Players hear of Ada alone, and so does the pane; the look comes last, so nobody's place or colour moves.
    for (const each of [ada.hears, hears]) expect(each.filter(({ type }) => type === 'presence').at(-1)).toMatchObject({ players: [{ name: 'Ada' }] });
    expect(session.getPlayers().map(({ name, watcher }) => [name, watcher])).toEqual([['Ada', undefined], ['GM', true]]);
    expect(playersOnly(session.getPlayers())).toHaveLength(1);
    expect(Object.keys(session.lines())).toEqual([ada.id]);
  });

  it('may only look', () => {
    const { session, look } = table();
    const onMessage = vi.fn();
    session.use({ onMessage });
    const { page } = look();
    const say = (message: Record<string, unknown>): void => page.send('control', JSON.stringify({ v: 1, ...message }));
    say({ type: 'token-move', sceneId: 's', tokenId: 't', x: 1, y: 1 });
    say({ type: 'map-ping', sceneId: 's', x: 1, y: 1 });
    say({ type: 'dice-roll', dice: { d20: 1 }, modifier: 0 });
    expect(onMessage).not.toHaveBeenCalled();
    say({ type: 'scene-resync', seq: 1 });
    expect(onMessage).toHaveBeenCalledOnce();
  });

  it('is gone with its link, and leaves the players where they are', () => {
    const { session, enter, look, players } = table();
    enter('Ada');
    const { page } = look();
    const onGone = vi.fn();
    session.use({ onGone });
    page.close();
    session.getPlayers();
    expect(players().map(({ name, status }) => [name, status])).toEqual([['Ada', 'admitted']]);
    expect(onGone).toHaveBeenCalledWith(expect.objectContaining({ watcher: true }));
  });

  it('is not a way in for a player: a message cannot ask for it', () => {
    const { session, asked, enter } = table();
    enter('GM', join('GM').replace('"v":1', '"v":1,"watch":true,"watcher":true,"as":"x"'));
    expect(asked).toEqual(['GM']);
    expect(session.getPlayers()).toEqual([expect.not.objectContaining({ watcher: true })]);
  });

  it("has a player's tokens and scene while it looks as them, and hears when they change", () => {
    const { session, enter, look } = table();
    const ada = enter('Ada');
    look(ada.id);
    look('nobody');
    const [, eye, other] = session.getPlayers();
    expect(eyesOf(session.getPlayers())).toEqual(new Map([[eye!.playerId, ada.id]]));
    const control = new TokenControl();
    const assignments = new SceneAssignments();
    control.lookAs(eyesOf(session.getPlayers()));
    assignments.lookAs(eyesOf(session.getPlayers()));
    const changed = vi.fn();
    control.onChange(changed);
    control.set('hero', ada.id, true);
    expect(changed).toHaveBeenCalledWith([ada.id, eye!.playerId]);
    expect(control.tokensOf(eye!.playerId)).toEqual(['hero']);
    expect(control.playersOf('hero')).toEqual([ada.id]);
    expect(control.tokensOf(other!.playerId)).toEqual([]);
    const [shown, cave] = [{ viewId: 'v', tabId: 'shown' }, { viewId: 'v', tabId: 'cave' }];
    assignments.assign(ada.id, cave, shown);
    expect(assignments.sceneOf(eye!.playerId, shown)).toEqual(cave);
    expect(assignments.sceneOf(other!.playerId, shown)).toEqual(shown);
    expect(assignments.assignedCount()).toBe(1);
  });
});

describe('how a player is reached', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('measures the answer to its own ping, and believes no other', () => {
    const { session, enter } = table();
    const { page, hears, id } = enter('Ada');
    expect(session.lines()[id]).toEqual({ way: null, delay: null });
    vi.advanceTimersByTime(5_000);
    const ping = hears.find(({ type }) => type === 'ping') as { t: number };
    vi.setSystemTime(Date.now() + 40);
    page.send('control', encodeControl({ v: 1, type: 'pong', t: ping.t - 9_000 }));
    expect(session.lines()[id]!.delay).toBeNull();
    page.send('control', encodeControl({ v: 1, type: 'pong', t: ping.t }));
    expect(session.lines()[id]!.delay).toBe(40);
  });

  it('says it in words', () => {
    const player: SessionPlayer = { playerId: 'a', name: 'Ada', status: 'admitted' };
    expect(lineText(player, { way: 'direct', delay: 42 })).toBe('direct, 42 ms');
    expect(lineText(player, { way: 'second', delay: null })).toBe('second way in');
    expect(lineText(player, undefined)).toBe('connected');
    expect(lineText({ ...player, status: 'gone' }, undefined)).toBe('away');
  });

  it('reads from the browser whether a relay is in between', async () => {
    const pc = (...entries: object[]): Pick<RTCPeerConnection, 'getStats'> => ({ getStats: () => Promise.resolve(entries as unknown as RTCStatsReport) });
    const ends = [{ id: 'h', type: 'local-candidate', candidateType: 'host' }, { id: 'r', type: 'local-candidate', candidateType: 'relay' }, { id: 'o', type: 'remote-candidate', candidateType: 'srflx' }];
    expect(await wayOf(pc())).toBeUndefined();
    expect(await wayOf(pc(...ends, { id: 'p', type: 'candidate-pair', localCandidateId: 'h', remoteCandidateId: 'o' }, { id: 't', type: 'transport', selectedCandidatePairId: 'p' }))).toBe('direct');
    expect(await wayOf(pc(...ends, { id: 'p', type: 'candidate-pair', selected: true, localCandidateId: 'r', remoteCandidateId: 'o' }))).toBe('relay');
  });
});

/** Two ports that pass messages on at once, copied as a real one does. */
function ports(): [MessagePort, MessagePort] {
  const make = (): MessagePort => ({ onmessage: null, close: vi.fn(), postMessage: () => undefined }) as unknown as MessagePort;
  const [a, b] = [make(), make()];
  const wire = (from: MessagePort, to: MessagePort): void => { from.postMessage = (data: unknown): void => { (to.onmessage as ((event: MessageEvent) => void) | null)?.({ data } as MessageEvent); }; };
  wire(a, b);
  wire(b, a);
  return [a, b];
}

describe('the link inside Obsidian', () => {
  it('carries both channels, and what comes before anyone listens', () => {
    const [a, b] = ports();
    const [gm, page] = [new PaneLink(a), new PaneLink(b)];
    gm.send('control', 'early');
    const got: Array<[Channel, unknown]> = [];
    page.onMessage((channel, data) => got.push([channel, data]));
    gm.send('assets', new ArrayBuffer(3));
    expect(got).toEqual([['control', 'early'], ['assets', new ArrayBuffer(3)]]);
    expect(gm.bufferedAmount('assets')).toBe(0);
  });

  it('counts what has not arrived, and tells once there is room', () => {
    const [a, b] = ports();
    const held: unknown[] = [];
    const pass = a.postMessage.bind(a) as (data: unknown) => void;
    a.postMessage = (data: unknown): void => { held.push(data); };
    const [gm, page] = [new PaneLink(a), new PaneLink(b)];
    page.onMessage(() => undefined);
    const drained = vi.fn();
    gm.onDrain('assets', 10, drained);
    for (let i = 0; i < 3; i++) gm.send('assets', new ArrayBuffer(8));
    expect(gm.bufferedAmount('assets')).toBe(24);
    pass(held.shift());
    expect(drained).not.toHaveBeenCalled();
    pass(held.shift());
    expect(drained).toHaveBeenCalledOnce();
  });

  it('ends for both sides once, and reads nothing that is not its own', () => {
    const [a, b] = ports();
    const [gm, page] = [new PaneLink(a), new PaneLink(b)];
    const ended = vi.fn();
    const got = vi.fn();
    page.onClose(ended);
    page.onMessage(got);
    a.postMessage({ channel: 'other', data: 'x' });
    a.postMessage('text');
    gm.close();
    gm.close();
    gm.send('control', 'late');
    expect(ended).toHaveBeenCalledOnce();
    expect(got).not.toHaveBeenCalled();
  });

  it('takes a port from Obsidian alone', async () => {
    const parent = { postMessage: vi.fn() };
    let hear: (event: unknown) => void = () => undefined;
    const win = { parent, addEventListener: (_: string, cb: (event: unknown) => void) => { hear = cb; }, setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window) } as unknown as Window;
    const anew = vi.fn();
    const client = paneClient(anew, win);
    const opening = client.connect('pane');
    expect(parent.postMessage).toHaveBeenCalledWith({ type: PANE_READY }, OBSIDIAN_ORIGIN);
    let settled = false;
    void opening.then(() => { settled = true; });
    const [port] = ports();
    hear({ origin: 'https://elsewhere.example', data: { type: PANE_PORT }, ports: [port] });
    hear({ origin: OBSIDIAN_ORIGIN, data: { type: 'other' }, ports: [port] });
    await Promise.resolve();
    expect(settled).toBe(false);
    hear({ origin: OBSIDIAN_ORIGIN, data: { type: PANE_PORT }, ports: [port] });
    expect((await opening).way).toBe('here');
    expect(anew).not.toHaveBeenCalled();
    // Another one later: the page looks anew over it.
    const [later] = ports();
    hear({ origin: OBSIDIAN_ORIGIN, data: { type: PANE_PORT }, ports: [later] });
    expect(anew).toHaveBeenCalledOnce();
    expect((await client.connect('pane')).way).toBe('here');
  });
});

describe('the frame in the pane', () => {
  const PAGE = 'https://page.example.org/table/?x=1#join=old';
  const open = (watch = vi.fn(() => true)) => {
    const host = document.body.createDiv();
    const onState = vi.fn();
    const frame = new PaneFrame(host, { pageUrl: PAGE, watch, onState });
    const element = host.querySelector('iframe')!;
    const posted = vi.spyOn(element.contentWindow!, 'postMessage').mockImplementation(() => undefined);
    const say = (origin: string, type: string, source: Window | null = element.contentWindow): void => { window.dispatchEvent(new MessageEvent('message', { origin, data: { type }, source })); };
    return { host, frame, element, posted, say, watch, onState };
  };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); document.body.empty(); });

  it('opens the players\' own page, without any join link', () => {
    expect(paneAddress(PAGE)).toBe(`https://page.example.org/table/?x=1&build=${CONNECT_BUILD}#players-view`);
    const { element } = open();
    expect(element.getAttribute('src')).toBe(paneAddress(PAGE));
    expect(element.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
  });

  it('hands a port to that page alone, and a new one to look as someone else', () => {
    const { frame, posted, say, watch, onState } = open();
    frame.lookAs('ada');
    say('https://elsewhere.example', PANE_READY);
    say('https://page.example.org', PANE_READY, window);
    expect(watch).not.toHaveBeenCalled();
    say('https://page.example.org', PANE_READY);
    expect(watch).toHaveBeenLastCalledWith(expect.any(PaneLink), 'ada');
    expect(posted).toHaveBeenCalledWith({ type: PANE_PORT }, 'https://page.example.org', [expect.anything()]);
    frame.lookAs(null);
    frame.lookAs(null);
    expect(watch).toHaveBeenCalledTimes(2);
    expect(watch).toHaveBeenLastCalledWith(expect.any(PaneLink), null);
    expect(onState.mock.calls.map(([state]) => String(state))).toEqual(['loading', 'shown']);
    vi.advanceTimersByTime(PAGE_ANSWER_MS);
    expect(onState).toHaveBeenCalledTimes(2);
  });

  it('says when the page does not answer, and leaves nothing behind', () => {
    const { host, frame, say, watch, onState } = open();
    vi.advanceTimersByTime(PAGE_ANSWER_MS);
    expect(onState).toHaveBeenLastCalledWith('silent');
    frame.dispose();
    say('https://page.example.org', PANE_READY);
    expect(watch).not.toHaveBeenCalled();
    expect(host.childElementCount).toBe(0);
  });
});
