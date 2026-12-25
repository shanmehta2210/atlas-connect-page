import { describe, expect, it, vi } from 'vitest';
import { connectByDoor, isDoorHost, knock, type DoorAddress } from '../../../../src/app/online/transport/doorClient';
import { createDoorHost, readHello } from '../../../../src/app/online/transport/doorHost';
import { KEEP_ALIVE_MS } from '../../../../src/app/online/transport/doorLink';
import { makeSeal, randomBytes, secretOf, secretText } from '../../../../src/app/online/transport/doorSeal';
import type { Channel, PeerLink } from '../../../../src/app/online/transport/types';
import { socketPair } from '../../../fake/doorSockets';

const secret = randomBytes(32);
const address: DoorAddress = { host: 'four-plain-test-words.trycloudflare.com', secret: secretText(secret) };

function table(): { links: PeerLink[]; pairs: ReturnType<typeof socketPair>[]; open: () => ReturnType<typeof socketPair>['player']; host: ReturnType<typeof createDoorHost> } {
  const links: PeerLink[] = [];
  const pairs: ReturnType<typeof socketPair>[] = [];
  const host = createDoorHost(secret, (link) => links.push(link));
  return { links, pairs, host, open: () => {
    const pair = socketPair();
    pairs.push(pair);
    host.arrived(pair.gm);
    return pair.player;
  } };
}

const heard = (link: PeerLink): Array<[Channel, unknown]> => {
  const list: Array<[Channel, unknown]> = [];
  link.onMessage((channel, data) => list.push([channel, data]));
  return list;
};

describe('the seal', () => {
  it('opens what the other end sealed, in its order only, and nothing changed or repeated', async () => {
    const [player, gm] = [randomBytes(16), randomBytes(16)];
    const [a, b] = await Promise.all([makeSeal(secret, player, gm, 'player'), makeSeal(secret, player, gm, 'gm')]);
    const one = await a.seal(new Uint8Array([1, 2, 3]));
    const two = await a.seal(new Uint8Array([4]));
    expect([...one]).not.toEqual(expect.arrayContaining([1, 2, 3, 4]));
    expect([...await b.open(one)]).toEqual([1, 2, 3]);
    await expect(b.open(one)).rejects.toThrow();
    // The one that did not open took the second's number: the connection is over by then.
    await expect(b.open(two)).rejects.toThrow();
    // What one end sealed is not taken for what the other did.
    const back = await makeSeal(secret, player, gm, 'player');
    await expect(back.open(one)).rejects.toThrow();
  });

  it('keeps the secret as text the link can carry', () => {
    expect(secretText(secret)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(secretOf(secretText(secret))).toEqual(secret);
    expect(secretOf('short')).toBeNull();
    expect(secretOf(`${'a'.repeat(42)}!`)).toBeNull();
  });
});

describe('the second way in', () => {
  it('makes one link of two sockets, and carries text and bytes both ways in order', async () => {
    const { links, pairs, open } = table();
    const player = await connectByDoor(address, undefined, open);
    expect(links).toHaveLength(1);
    const gm = links[0]!;
    const atGm = heard(gm);
    const atPlayer = heard(player);
    player.send('control', '{"type":"join"}');
    player.send('assets', 'want');
    gm.send('assets', new Uint8Array([7, 8, 9]).buffer);
    for (let i = 0; i < 20; i++) gm.send('control', `n${i}`);
    await vi.waitFor(() => expect(atPlayer).toHaveLength(21));
    expect(atGm).toEqual(expect.arrayContaining([['control', '{"type":"join"}'], ['assets', 'want']]));
    expect(atPlayer.filter(([channel]) => channel === 'control').map(([, data]) => data)).toEqual(Array.from({ length: 20 }, (_, i) => `n${i}`));
    const bytes = atPlayer.find(([channel]) => channel === 'assets')![1];
    expect(bytes).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(bytes as ArrayBuffer)]).toEqual([7, 8, 9]);
    // Whoever passes it on reads none of it.
    const seen = pairs.flatMap(({ passed }) => passed).map((message) => new TextDecoder('latin1').decode(message)).join('\n');
    for (const word of ['join', 'want', 'n19', 'control', address.secret]) expect(seen).not.toContain(word);
  });

  it('keeps what the GM says at once until the player listens', async () => {
    const pairs: ReturnType<typeof socketPair>[] = [];
    const host = createDoorHost(secret, (link) => { link.send('control', 'first'); link.send('assets', 'second'); });
    const player = await connectByDoor(address, undefined, () => {
      const pair = socketPair();
      pairs.push(pair);
      host.arrived(pair.gm);
      return pair.player;
    });
    await new Promise((resolve) => { setTimeout(resolve, 10); });
    expect(heard(player)).toEqual(expect.arrayContaining([['control', 'first'], ['assets', 'second']]));
  });

  it('lets nobody in who does not hold the secret, and tells them nothing', async () => {
    const { links, pairs, open } = table();
    await expect(connectByDoor({ ...address, secret: secretText(randomBytes(32)) }, undefined, open)).rejects.toMatchObject({ code: 'door' });
    expect(links).toHaveLength(0);
    // Only its own half of the greeting: a number.
    expect(pairs[0]!.passed.filter((bytes) => bytes.length !== 17)).toHaveLength(1);
  });

  it('ends when a message on the way was changed', async () => {
    const { links, pairs, open } = table();
    const player = await connectByDoor(address, undefined, open);
    const atGm = heard(links[0]!);
    const closed = vi.fn();
    links[0]!.onClose(closed);
    pairs[0]!.to.gm(new Uint8Array(40));
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    player.send('control', 'late');
    expect(atGm).toEqual([]);
  });

  it('delivers what was sent before closing, and closes both ends once', async () => {
    const { links, open } = table();
    const player = await connectByDoor(address, undefined, open);
    const atPlayer = heard(player);
    const [here, there] = [vi.fn(), vi.fn()];
    links[0]!.onClose(here);
    player.onClose(there);
    links[0]!.send('control', 'bye');
    links[0]!.close();
    links[0]!.send('control', 'too late');
    await vi.waitFor(() => expect(there).toHaveBeenCalledOnce());
    expect(here).toHaveBeenCalledOnce();
    expect(atPlayer).toEqual([['control', 'bye']]);
    expect(player.bufferedAmount('control')).toBe(0);
  });

  it('ends when either of its sockets does', async () => {
    for (const which of [0, 1]) {
      const { links, pairs, open } = table();
      const player = await connectByDoor(address, undefined, open);
      const [here, there] = [vi.fn(), vi.fn()];
      links[0]!.onClose(here);
      player.onClose(there);
      pairs[which]!.gm.close();
      await vi.waitFor(() => { expect(here).toHaveBeenCalledOnce(); expect(there).toHaveBeenCalledOnce(); }, 3000);
    }
  });

  it('says when a full channel has emptied', async () => {
    const { links, pairs, open } = table();
    await connectByDoor(address, undefined, open);
    const gm = links[0]!;
    const drained = vi.fn();
    gm.onDrain('assets', 1000, drained);
    const assets = pairs[1]!;
    assets.full.gm = 5000;
    gm.send('assets', new ArrayBuffer(10));
    expect(gm.bufferedAmount('assets')).toBeGreaterThan(5000);
    await new Promise((resolve) => { setTimeout(resolve, 60); });
    expect(drained).not.toHaveBeenCalled();
    assets.full.gm = 400;
    await vi.waitFor(() => expect(drained).toHaveBeenCalledOnce());
  });

  it('is told of room by a socket that knows, without waiting for a timer', async () => {
    const { links, pairs, open } = table();
    await connectByDoor(address, undefined, open);
    const timers = vi.spyOn(window, 'setInterval').mockImplementation(() => 1 as unknown as ReturnType<typeof setInterval>);
    const drained = vi.fn();
    links[0]!.onDrain('assets', 0, drained);
    pairs[1]!.full.gm = 0;
    // Nothing stays in the socket: there is room as soon as the message is sealed.
    links[0]!.send('assets', new ArrayBuffer(10));
    expect(drained).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(drained).toHaveBeenCalledOnce());
    timers.mockRestore();
  });

  it('keeps an unused socket open with a sealed nothing', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const { links, pairs, open } = table();
      const player = await connectByDoor(address, undefined, open);
      const [atGm, atPlayer] = [heard(links[0]!), heard(player)];
      const before = pairs.map(({ passed }) => passed.length);
      vi.advanceTimersByTime(KEEP_ALIVE_MS);
      await vi.waitFor(() => expect(pairs.map(({ passed }, at) => passed.length - before[at]!)).toEqual([2, 2]));
      player.send('control', 'after');
      await vi.waitFor(() => expect(atGm).toEqual([['control', 'after']]));
      expect(atPlayer).toEqual([]);
      player.close();
      expect(vi.getTimerCount()).toBeLessThan(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers a knock without making a link, and closes', async () => {
    const { links, open, host } = table();
    expect(await knock(address, open)).toBeGreaterThanOrEqual(0);
    expect(links).toHaveLength(0);
    host.close();
    await expect(knock(address, open)).rejects.toMatchObject({ code: 'door' });
  });

  it('can be called off', async () => {
    const off = new AbortController();
    const silent = socketPair();
    const joining = connectByDoor(address, off.signal, () => silent.player);
    off.abort();
    await expect(joining).rejects.toMatchObject({ code: 'aborted' });
  });

  it('reads only a greeting that is one', () => {
    expect(readHello('{"link":"abcdefgh","channel":"control"}')).toEqual({ link: 'abcdefgh', channel: 'control' });
    expect(readHello('{"probe":true}')).toEqual({ probe: true });
    for (const wrong of ['', '{}', 'null', '[]', '{"link":"abcdefgh","channel":"other"}', '{"link":"a b","channel":"control"}', new ArrayBuffer(2), `{"link":"${'a'.repeat(300)}"}`]) expect(readHello(wrong)).toBeNull();
  });

  it('goes to a tunnel\'s address and to no other', () => {
    expect(isDoorHost('some-four-plain-words.trycloudflare.com')).toBe(true);
    for (const wrong of ['trycloudflare.com', 'api.trycloudflare.com', 'a.b.trycloudflare.com', 'evil.example', 'x.trycloudflare.com.evil.example', 'x.trycloudflare.com/other', 'X.trycloudflare.com', '-x.trycloudflare.com']) expect(isDoorHost(wrong)).toBe(false);
  });
});
