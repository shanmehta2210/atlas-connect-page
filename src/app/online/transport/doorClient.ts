/** A player's end of the second way in: the browser's own web sockets to the address the join link names. */
import { randomId } from '../ids';
import { WELCOME, type DoorHello } from './doorHost';
import { DoorChannel, DoorLink, type DoorSocket } from './doorLink';
import { secretOf } from './doorSeal';
import { Inbox } from './peerLink';
import { TransportFailure } from './peerOptions';
import type { Channel, PeerLink } from './types';

/** Where a session's second way in is, and the secret both ends seal with. */
export interface DoorAddress {
  host: string;
  secret: string;
}

/** The only addresses a link may name: those the GM's tunnel gets. */
const DOOR_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com$/;
export const isDoorHost = (host: string): boolean => DOOR_HOST.test(host) && host !== 'api.trycloudflare.com';

export const DOOR_PATH = '/door';
export const DOOR_OPEN_MS = 12_000;

export type OpenSocket = (host: string) => DoorSocket;

function browserSocket(host: string): DoorSocket {
  const socket = new WebSocket(`wss://${host}${DOOR_PATH}`);
  socket.binaryType = 'arraybuffer';
  const early: Array<Uint8Array<ArrayBuffer>> = [];
  socket.addEventListener('open', () => { for (const bytes of early.splice(0)) socket.send(bytes); });
  return {
    send: (bytes) => {
      if (socket.readyState === WebSocket.CONNECTING) early.push(bytes);
      else if (socket.readyState === WebSocket.OPEN) socket.send(bytes);
    },
    buffered: () => socket.bufferedAmount,
    onMessage: (cb) => socket.addEventListener('message', ({ data }) => { if (data instanceof ArrayBuffer) cb(new Uint8Array(data)); }),
    // One that never opened reports an error and then closes, so closing is all there is to hear.
    onClose: (cb) => socket.addEventListener('close', () => cb(), { once: true }),
    close: () => socket.close(),
  };
}

/** Opens a socket, says `hello` and waits for the GM's answer; `after` hears what follows it. */
function greeted(door: DoorAddress, hello: DoorHello, open: OpenSocket, after: (data: string | ArrayBuffer) => void = () => undefined): { channel: DoorChannel | null; welcome: Promise<void> } {
  const secret = secretOf(door.secret);
  const failure = (message: string): TransportFailure => new TransportFailure('door', message);
  if (!secret || !isDoorHost(door.host)) return { channel: null, welcome: Promise.reject(failure('The link names no second way in')) };
  let answer: (error?: Error) => void = () => undefined;
  const welcome = new Promise<void>((resolve, reject) => { answer = (error): void => { if (error) reject(error); else resolve(); }; });
  const channel: DoorChannel = new DoorChannel(open(door.host), secret, 'player', (data) => {
    if (data !== WELCOME) { answer(failure('An unknown answer')); return; }
    channel.onData = after;
    answer();
  });
  channel.onClose(() => answer(failure('The second way in did not open')));
  channel.send(JSON.stringify(hello));
  return { channel, welcome };
}

/** Joins by the second way in. Settles within `DOOR_OPEN_MS`. */
export function connectByDoor(door: DoorAddress, signal?: AbortSignal, open: OpenSocket = browserSocket): Promise<PeerLink> {
  return new Promise((resolve, reject) => {
    const link = randomId(12);
    const inbox = new Inbox();
    const halves = (['control', 'assets'] as const).map((channel) => ({ name: channel, ...greeted(door, { link, channel }, open, (data) => inbox.push(channel, data)) }));
    let done = false;
    const fail = (error: unknown): void => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      for (const { channel } of halves) channel?.close();
      reject(error instanceof Error ? error : new TransportFailure('door', String(error)));
    };
    const timer = window.setTimeout(() => fail(new TransportFailure('timeout', 'The second way in did not answer')), DOOR_OPEN_MS);
    signal?.addEventListener('abort', () => fail(new TransportFailure('aborted', 'Not needed any more')), { once: true });
    // One half that is let in and closes again before the other is there: no link comes of it.
    for (const { channel } of halves) channel?.onClose(() => fail(new TransportFailure('door', 'The second way in closed')));
    Promise.all(halves.map(({ welcome }) => welcome)).then(() => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      const channels = Object.fromEntries(halves.map(({ name, channel }) => [name, channel])) as Record<Channel, DoorChannel>;
      resolve(new DoorLink(door.host, channels, inbox));
    }, fail);
  });
}

/** Whether the second way in answers from here, and how long that takes; rejects when it does not. */
export async function knock(door: DoorAddress, open: OpenSocket = browserSocket): Promise<number> {
  const start = performance.now();
  const { channel, welcome } = greeted(door, { probe: true }, open);
  let timer = 0;
  try {
    await Promise.race([welcome, new Promise((_, reject) => { timer = window.setTimeout(() => reject(new TransportFailure('timeout', 'No answer')), DOOR_OPEN_MS); })]);
    return Math.round(performance.now() - start);
  } finally {
    window.clearTimeout(timer);
    channel?.close();
  }
}
