/**
 * The link of the GM's own look at what players see: the player page in a pane of the GM's Obsidian, and Connect beside
 * it. Both stand in one app, so the link is a message port and nothing goes over a network. The page says it is there;
 * Connect answers with a port, and with another one whenever it is to look anew.
 */
import { Inbox } from './peerLink';
import { TransportFailure } from './peerOptions';
import type { Channel, ClientTransport, PeerLink, Unsubscribe } from './types';

/** What follows the page's address in the pane, in place of a join link. */
export const PANE_HASH = '#players-view';
/** Where Obsidian's own windows come from: no web page can say it is that. */
export const OBSIDIAN_ORIGIN = 'app://obsidian.md';
/** The page is loaded and listens. */
export const PANE_READY = 'atlas-connect:players-view-ready';
/** Here is a port to the session. */
export const PANE_PORT = 'atlas-connect:players-view-port';
/** How long a page waits for its port. */
export const PANE_PORT_MS = 10_000;

export const isPaneMessage = (data: unknown, type: string): boolean => typeof data === 'object' && data !== null && (data as { type?: unknown }).type === type;

/** What goes over the port: a message of a channel, how much of a channel arrived, or the end. */
type Parcel =
  | { channel: Channel; data: string | ArrayBuffer }
  | { arrived: Channel; bytes: number }
  | { over: true };

const CHANNELS: readonly Channel[] = ['control', 'assets'];
const sizeOf = (data: string | ArrayBuffer): number => (typeof data === 'string' ? data.length : data.byteLength);

/** Reads a parcel; null for anything else. */
function parcelOf(value: unknown): Parcel | null {
  if (typeof value !== 'object' || value === null) return null;
  const given = value as Record<string, unknown>;
  if (given.over === true) return { over: true };
  if (CHANNELS.includes(given.channel as Channel) && (typeof given.data === 'string' || given.data instanceof ArrayBuffer)) return { channel: given.channel as Channel, data: given.data };
  if (CHANNELS.includes(given.arrived as Channel) && typeof given.bytes === 'number') return { arrived: given.arrived as Channel, bytes: given.bytes };
  return null;
}

interface Way { waiting: number; threshold: number; drains: Set<() => void> }

export class PaneLink implements PeerLink {
  readonly remoteId = 'pane';
  readonly way = 'here' as const;
  private closed = false;
  private readonly inbox = new Inbox();
  private readonly closes = new Set<() => void>();
  private readonly ways: Record<Channel, Way> = {
    control: { waiting: 0, threshold: 0, drains: new Set() },
    assets: { waiting: 0, threshold: 0, drains: new Set() },
  };

  constructor(private readonly port: MessagePort) {
    port.onmessage = (event: MessageEvent): void => this.arrived(event.data);
  }

  send(channel: Channel, data: string | ArrayBuffer): void {
    if (this.closed) return;
    this.ways[channel].waiting += sizeOf(data);
    this.post({ channel, data });
  }

  /** What the other end has not said it has: a map of many megabytes goes in turns, not at one go. */
  bufferedAmount(channel: Channel): number { return this.closed ? 0 : this.ways[channel].waiting; }

  onDrain(channel: Channel, threshold: number, cb: () => void): Unsubscribe {
    const way = this.ways[channel];
    way.threshold = threshold;
    way.drains.add(cb);
    return () => way.drains.delete(cb);
  }

  onMessage(cb: (channel: Channel, data: unknown) => void): Unsubscribe {
    return this.inbox.subscribe((channel, data) => { if (!this.closed) cb(channel, data); });
  }

  onClose(cb: () => void): Unsubscribe {
    this.closes.add(cb);
    return () => this.closes.delete(cb);
  }

  close(): void {
    if (this.closed) return;
    this.post({ over: true });
    this.end();
  }

  private post(parcel: Parcel): void { this.port.postMessage(parcel); }

  private arrived(value: unknown): void {
    const parcel = parcelOf(value);
    if (this.closed || !parcel) return;
    if ('over' in parcel) { this.end(); return; }
    if ('channel' in parcel) {
      this.post({ arrived: parcel.channel, bytes: sizeOf(parcel.data) });
      this.inbox.push(parcel.channel, parcel.data);
      return;
    }
    const way = this.ways[parcel.arrived];
    const before = way.waiting;
    way.waiting = Math.max(0, before - parcel.bytes);
    if (before > way.threshold && way.waiting <= way.threshold) for (const cb of [...way.drains]) cb();
  }

  private end(): void {
    this.closed = true;
    // Closed a moment later: what was sent before still goes.
    window.setTimeout(() => this.port.close(), 0);
    for (const cb of [...this.closes]) cb();
    this.closes.clear();
  }
}

/** The page's side: asks the Obsidian window it stands in for a port. `anew`: a port came unasked, so the page is to look again over it. */
export function paneClient(anew: () => void, win: Window = window): ClientTransport {
  let next: MessagePort | null = null;
  let take: ((port: MessagePort) => void) | null = null;
  win.addEventListener('message', (event: MessageEvent) => {
    const [port] = event.ports;
    if (event.origin !== OBSIDIAN_ORIGIN || !port || !isPaneMessage(event.data, PANE_PORT)) return;
    if (take) { take(port); return; }
    next?.close();
    next = port;
    anew();
  });
  return {
    connect: () => new Promise((resolve, reject) => {
      if (next) {
        const port = next;
        next = null;
        resolve(new PaneLink(port));
        return;
      }
      const timer = win.setTimeout(() => {
        take = null;
        reject(new TransportFailure('timeout', 'Obsidian gave no way to the session'));
      }, PANE_PORT_MS);
      take = (port): void => {
        win.clearTimeout(timer);
        take = null;
        resolve(new PaneLink(port));
      };
      win.parent.postMessage({ type: PANE_READY }, OBSIDIAN_ORIGIN);
    }),
  };
}
