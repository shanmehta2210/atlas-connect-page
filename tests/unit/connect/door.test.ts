import http from 'node:http';
import { createHash, randomBytes as nodeBytes } from 'node:crypto';
import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DoorSocket } from '../../../src/app/online/transport/doorLink';
import type { NodeChild, NodeParts } from '../../../src/connect/door/nodeParts';
import { doorAnswers, NO_PROGRAM_TEXT, openDoor, tryDoor } from '../../../src/connect/door/openDoor';
import { secondWayIn } from '../../../src/connect/door/secondWayIn';
import { addressIn, complaintIn, findTunnelProgram, openTunnel, TUNNEL_OPEN_MS } from '../../../src/connect/door/tunnel';
import { frameReader, listenForDoors, MAX_MESSAGE_BYTES, type DoorServer } from '../../../src/connect/door/webSocketServer';

const notices = vi.hoisted(() => [] as string[]);
vi.mock('obsidian', async (original) => ({ ...await original<object>(), Notice: class { constructor(text: string) { notices.push(text); } } }));

const node = { http, crypto: { createHash } } as unknown as Pick<NodeParts, 'http' | 'crypto'>;
const servers: DoorServer[] = [];
afterEach(() => { for (const server of servers.splice(0)) server.close(); vi.useRealTimers(); notices.length = 0; });

/** A frame as a browser sends it: masked. */
function masked(opcode: number, content: Uint8Array, last = true): Buffer {
  const { length } = content;
  const head = length < 126 ? Buffer.from([0, 0x80 | length]) : length < 65536 ? Buffer.from([0, 0xfe, length >> 8, length & 255]) : Buffer.concat([Buffer.from([0, 0xff, 0, 0, 0, 0]), Buffer.from([length >>> 24, (length >> 16) & 255, (length >> 8) & 255, length & 255])]);
  head[0] = (last ? 0x80 : 0) | opcode;
  const mask = nodeBytes(4);
  return Buffer.concat([head, mask, Buffer.from(content.map((byte, at) => byte ^ mask[at & 3]!))]);
}
const reader = (): { read(bytes: Uint8Array): void; messages: Uint8Array[]; pings: Uint8Array[]; ended: ReturnType<typeof vi.fn> } => {
  const messages: Uint8Array[] = [];
  const pings: Uint8Array[] = [];
  const ended = vi.fn();
  return { messages, pings, ended, read: frameReader({ message: (bytes) => messages.push(bytes), ping: (bytes) => pings.push(bytes), ended }) };
};

describe('reading web socket frames', () => {
  it('reads messages of every length, however the bytes arrive', () => {
    const wanted = [0, 1, 125, 126, 300, 65535, 65536, 200_000].map((length) => new Uint8Array(nodeBytes(length)));
    const all = Buffer.concat(wanted.map((content) => masked(2, content)));
    for (const step of [7, 1000, 65_536, all.length]) {
      const { read, messages, ended } = reader();
      for (let at = 0; at < all.length; at += step) read(all.subarray(at, at + step));
      expect(messages.map((bytes) => Buffer.from(bytes).equals(Buffer.from(wanted[messages.indexOf(bytes)]!)))).toEqual(wanted.map(() => true));
      expect(ended).not.toHaveBeenCalled();
    }
  });

  it('joins the pieces of a message, with a ping between them', () => {
    const { read, messages, pings } = reader();
    read(Buffer.concat([masked(2, Buffer.from([1, 2]), false), masked(9, Buffer.from([5])), masked(0, Buffer.from([3]), false), masked(0, Buffer.from([4]))]));
    expect(messages.map((bytes) => [...bytes])).toEqual([[1, 2, 3, 4]]);
    expect(pings.map((bytes) => [...bytes])).toEqual([[5]]);
  });

  it('ends at anything a browser would not send, and hears nothing after it', () => {
    const wrong: Buffer[] = [
      Buffer.from([0x82, 0x01, 7]), // not masked
      masked(1, Buffer.from('text')), // text
      masked(0, Buffer.from([1])), // a piece of nothing
      Buffer.concat([masked(2, Buffer.from([1]), false), masked(2, Buffer.from([2]))]), // a new message inside another
      masked(9, Buffer.alloc(126)), // too long a ping
      Buffer.from([0xc2, 0x81, 0, 0, 0, 0, 7]), // an extension nobody agreed on
      Buffer.from([0x82, 0xff, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]), // four gigabytes
      Buffer.from([0x82, 0xff, 0, 0, 0, 0, 0, 0x20, 0, 0, 0, 0, 0, 0]), // two megabytes
      masked(8, Buffer.alloc(0)), // goodbye
    ];
    for (const bytes of wrong) {
      const { read, messages, ended } = reader();
      read(bytes);
      read(masked(2, Buffer.from([1])));
      expect(ended).toHaveBeenCalledOnce();
      expect(messages).toEqual([]);
    }
    const { read, ended } = reader();
    const half = Buffer.alloc(MAX_MESSAGE_BYTES / 2 + 1);
    read(Buffer.concat([masked(2, half, false), masked(0, half)]));
    expect(ended).toHaveBeenCalledOnce();
  });
});

describe('the GM\'s web socket server', () => {
  async function listen(): Promise<{ port: number; arrived: DoorSocket[]; got: Uint8Array[] }> {
    const arrived: DoorSocket[] = [];
    const got: Uint8Array[] = [];
    const server = await listenForDoors(node, (socket) => { arrived.push(socket); socket.onMessage((bytes) => got.push(bytes)); });
    servers.push(server);
    return { port: server.port, arrived, got };
  }
  const upgrade = (port: number, path = '/door', extra: Record<string, string> = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; socket: net.Socket | null }> => new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', ...extra } });
    request.on('upgrade', ({ headers, statusCode }, socket) => resolve({ status: statusCode!, headers, socket: socket as net.Socket }));
    request.on('response', (response) => { response.resume(); resolve({ status: response.statusCode!, headers: response.headers, socket: null }); });
    request.on('error', reject);
    request.end();
  });

  it('shakes hands as the standard says, and carries messages both ways', async () => {
    const { port, arrived, got } = await listen();
    const { status, headers, socket } = await upgrade(port);
    expect(status).toBe(101);
    // The example of RFC 6455.
    expect(headers['sec-websocket-accept']).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
    const back: Buffer[] = [];
    socket!.on('data', (bytes: Buffer) => back.push(bytes));
    socket!.write(masked(2, Buffer.from([1, 2, 3])));
    socket!.write(masked(9, Buffer.from([9])));
    await vi.waitFor(() => expect(got).toHaveLength(1));
    expect([...got[0]!]).toEqual([1, 2, 3]);
    arrived[0]!.send(new Uint8Array([4, 5]));
    await vi.waitFor(() => expect([...Buffer.concat(back)]).toEqual([0x8a, 1, 9, 0x82, 2, 4, 5]));
    const gone = vi.fn();
    arrived[0]!.onClose(gone);
    const ended = new Promise((resolve) => { socket!.on('end', resolve); });
    arrived[0]!.send(new Uint8Array([6]));
    arrived[0]!.close();
    await ended;
    expect([...Buffer.concat(back)].slice(-7)).toEqual([0x82, 1, 6, 0x88, 2, 0x03, 0xe8]);
    expect(gone).toHaveBeenCalledOnce();
    socket!.destroy();
  });

  it('shows nothing to anyone else, and listens on this computer only', async () => {
    const { port, arrived } = await listen();
    expect((await upgrade(port, '/')).status).toBe(404);
    expect((await upgrade(port, '/door', { 'Sec-WebSocket-Key': 'short' })).status).toBe(404);
    expect((await upgrade(port, '/door', { 'Sec-WebSocket-Version': '8' })).status).toBe(404);
    const page = await new Promise<number>((resolve) => { http.get({ host: '127.0.0.1', port, path: '/door' }, (response) => { response.resume(); resolve(response.statusCode!); }); });
    expect(page).toBe(404);
    expect(arrived).toHaveLength(0);
    const spy = vi.spyOn(http.Server.prototype, 'listen');
    await listen();
    expect(spy.mock.calls[0]!.slice(0, 2)).toEqual([0, '127.0.0.1']);
    spy.mockRestore();
  });
});

const BOX = `2026-12-25T05:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...
2026-12-25T05:00:02Z INF +----------------------------+
2026-12-25T05:00:02Z INF |  https://some-four-plain-words.trycloudflare.com  |
`;
const UP = '2026-12-25T05:00:03Z INF Registered tunnel connection connIndex=0 protocol=quic\n';
const NO = '2026-12-25T05:00:00Z ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: lookup api.trycloudflare.com: no such host\n';

function program(): { parts: Pick<NodeParts, 'childProcess'>; say(text: string): void; exit(): void; kill: ReturnType<typeof vi.fn>; spawn: ReturnType<typeof vi.fn> } {
  const hear: Record<string, (value: never) => void> = {};
  const kill = vi.fn(() => true);
  const child = { stderr: { on: (_: string, cb: (bytes: never) => void) => { hear.data = cb; } }, on: (event: string, cb: (value: never) => void) => { hear[event] = cb; }, kill } as unknown as NodeChild;
  const spawn = vi.fn(() => child);
  return { parts: { childProcess: { spawn } }, kill, spawn, say: (text) => hear.data!(Buffer.from(text) as never), exit: () => hear.exit!(1 as never) };
}

describe('the tunnel', () => {
  it('finds the address in what cloudflared says, and its complaint', () => {
    expect(addressIn(BOX)).toBe('some-four-plain-words.trycloudflare.com');
    expect(addressIn(NO)).toBeNull();
    expect(complaintIn(NO)).toMatch(/^failed to request quick Tunnel/);
    expect(complaintIn(BOX)).toBeNull();
  });

  it('is there once Cloudflare holds it, and is told to stop with the session and with Obsidian', async () => {
    const { parts, say, spawn, kill, exit } = program();
    const opening = openTunnel(parts, '/usr/bin/cloudflared', 4321);
    expect(spawn).toHaveBeenCalledWith('/usr/bin/cloudflared', ['tunnel', '--no-autoupdate', '--grace-period', '1s', '--url', 'http://127.0.0.1:4321'], expect.anything());
    say(BOX.slice(0, 120));
    say(BOX.slice(120));
    say(UP);
    const tunnel = await opening;
    expect(tunnel.host).toBe('some-four-plain-words.trycloudflare.com');
    const ended = vi.fn();
    tunnel.onEnded(ended);
    window.dispatchEvent(new Event('beforeunload'));
    expect(kill).toHaveBeenCalledOnce();
    exit();
    expect(ended).toHaveBeenCalledOnce();
    tunnel.close();
    expect(kill).toHaveBeenCalledOnce();
  });

  it('gives up with cloudflared\'s own words when it stops, or in time when it says nothing', async () => {
    vi.useFakeTimers();
    const one = program();
    const failing = expect(openTunnel(one.parts, 'x', 1)).rejects.toThrow('no such host');
    one.say(NO);
    one.exit();
    await failing;
    const two = program();
    const silent = expect(openTunnel(two.parts, 'x', 1)).rejects.toThrow('no address');
    await vi.advanceTimersByTimeAsync(TUNNEL_OPEN_MS);
    await silent;
    expect(two.kill).toHaveBeenCalledOnce();
  });

  it('looks for the program in the folders of programs only', () => {
    const at = (files: string[], PATH: string, platform = 'linux'): string | null => findTunnelProgram({
      process: { env: { PATH }, platform }, path: { join: (...parts) => parts.join('/'), delimiter: ':' },
      fs: { accessSync: (path) => { if (!files.includes(path)) throw new Error('none'); } },
    });
    expect(at(['/usr/bin/cloudflared'], '')).toBe('/usr/bin/cloudflared');
    expect(at(['/home/me/bin/cloudflared', '/usr/bin/cloudflared'], '/home/me/bin:/usr/bin')).toBe('/home/me/bin/cloudflared');
    expect(at(['./cloudflared', 'cloudflared'], '.:')).toBeNull();
  });
});

describe('opening the second way in', () => {
  const address = { host: 'some-four-plain-words.trycloudflare.com', secret: 'x'.repeat(43) };
  const door = () => ({ address, onLink: () => () => undefined, onClosed: () => () => undefined, close: vi.fn() });

  it('says so where the program is missing', async () => {
    await expect(openDoor(null)).rejects.toThrow(NO_PROGRAM_TEXT);
    expect(await tryDoor(() => openDoor(null))).toEqual({ works: false, text: expect.stringContaining('not installed') });
  });

  it('opens nothing unless it is wanted, and lets the session start without it when it does not open', async () => {
    const open = vi.fn(() => Promise.reject(new Error('no such host')));
    expect(await secondWayIn(false, open)).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(await secondWayIn(true, open)).toBeNull();
    expect(notices).toEqual([expect.stringContaining('no such host')]);
  });

  it('knocks from outside and tells only of silence, not of a session that ended', async () => {
    const one = door();
    expect((await secondWayIn(true, () => Promise.resolve(one), () => Promise.resolve(80)))!.address).toBe(address);
    const two = await secondWayIn(true, () => Promise.resolve(door()), () => Promise.resolve(null));
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    expect(two).not.toBeNull();
    const three = await secondWayIn(true, () => Promise.resolve(one), async (_, wanted) => { await Promise.resolve(); await Promise.resolve(); return wanted!() ? 1 : null; });
    three!.close();
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    expect(notices).toHaveLength(1);
    expect(one.close).toHaveBeenCalledOnce();
  });

  it('knocks again until a new address is known', async () => {
    vi.useFakeTimers();
    const ask = vi.fn().mockRejectedValueOnce(new Error('not yet')).mockResolvedValue(90);
    const answering = doorAnswers(address, undefined, ask);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await answering).toBe(90);
    expect(ask).toHaveBeenCalledTimes(2);
    const never = doorAnswers(address, undefined, () => Promise.reject(new Error('no')));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await never).toBeNull();
  });
});
