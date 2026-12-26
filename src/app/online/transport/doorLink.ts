/**
 * The second way in, from its socket up: one web socket for each of a link's two channels, sealed at both ends
 * (`doorSeal.ts`). A web socket is ordinary web traffic, so it passes where a network lets no direct connection through.
 */
import { DOOR_VERSION, makeSeal, NONCE_BYTES, randomBytes, type DoorSide, type Seal } from './doorSeal';
import type { Inbox } from './peerLink';
import type { Channel, PeerLink, Unsubscribe } from './types';

type Bytes = Uint8Array<ArrayBuffer>;

/** A web socket as either end has it: the browser's own (`doorClient.ts`), or the GM's (`webSocketServer.ts`). */
export interface DoorSocket {
  send(bytes: Bytes): void;
  /** Bytes given to `send` that have not left yet. */
  buffered(): number;
  /** Told when there is room again, by a socket that knows (a browser's does not). */
  onRoom?(cb: () => void): void;
  onMessage(cb: (bytes: Bytes) => void): void;
  /** Called once. */
  onClose(cb: () => void): void;
  /** Closes once what was sent has left. */
  close(): void;
}

/** What a sealed message holds, in its first byte. */
const TEXT = 0;
const DATA = 1;
/** Nothing: it only keeps whoever passes the socket on from closing it as unused. */
const ALIVE = 2;

/** Sockets nothing passes on are closed on the way, some after a minute or two. */
export const KEEP_ALIVE_MS = 25_000;
/** How often a full channel looks whether it has emptied. */
export const DRAIN_POLL_MS = 20;

/** How long a link whose assets channel ended waits for the end of the other. */
export const GOODBYE_MS = 1_000;

/** One sealed socket: whole messages in order, or none at all. */
export class DoorChannel {
  private readonly nonce = randomBytes(NONCE_BYTES);
  private readonly sealed: Promise<Seal>;
  private agree: (seal: Promise<Seal>) => void = () => undefined;
  private met = false;
  private over = false;
  private waiting = 0;
  private sending: Promise<void> = Promise.resolve();
  private reading: Promise<void> = Promise.resolve();
  private readonly closes = new Set<() => void>();
  private readonly drains = new Set<() => void>();
  private threshold = 0;
  private poll: number | null = null;
  private readonly alive: number;

  constructor(
    private readonly socket: DoorSocket, private readonly secret: Bytes, private readonly side: DoorSide,
    /** Hears every message; the first ones are the greeting (`doorHost.ts`, `doorClient.ts`). */
    public onData: (data: string | ArrayBuffer) => void,
  ) {
    this.sealed = new Promise((resolve) => { this.agree = resolve; });
    this.sealed.catch(() => undefined);
    socket.onMessage((bytes) => this.arrived(bytes));
    socket.onRoom?.(() => this.look());
    // What came before the end is still being opened: a goodbye is heard first.
    socket.onClose(() => { void this.reading.then(() => this.end()); });
    this.alive = window.setInterval(() => { if (this.met) this.write(ALIVE, new Uint8Array()); }, KEEP_ALIVE_MS);
    if (side === 'player') this.greet();
  }

  get closed(): boolean { return this.over; }

  send(data: string | ArrayBuffer): void {
    if (typeof data === 'string') this.write(TEXT, new Uint8Array(new TextEncoder().encode(data)));
    else this.write(DATA, new Uint8Array(data));
  }

  buffered(): number { return this.over ? 0 : this.waiting + this.socket.buffered(); }

  onClose(cb: () => void): Unsubscribe {
    this.closes.add(cb);
    return () => this.closes.delete(cb);
  }

  onDrain(threshold: number, cb: () => void): Unsubscribe {
    this.threshold = threshold;
    this.drains.add(cb);
    return () => this.drains.delete(cb);
  }

  /** Ends at once for this side; what was sent before still leaves. */
  close(): void {
    if (this.over) return;
    this.end();
    void this.sending.then(() => this.socket.close());
  }

  private greet(): void {
    this.socket.send(new Uint8Array([DOOR_VERSION, ...this.nonce]));
  }

  private write(kind: number, bytes: Bytes): void {
    if (this.over) return;
    const message = new Uint8Array(bytes.length + 1);
    message[0] = kind;
    message.set(bytes, 1);
    this.waiting += message.length;
    const sealing = this.sealed.then((seal) => seal.seal(message));
    this.sending = this.sending.then(async () => {
      const sealed = await sealing;
      this.waiting -= message.length;
      this.socket.send(sealed);
      this.look();
    }).catch(() => this.end());
    if (this.poll === null && this.buffered() > this.threshold) this.watch();
  }

  /** A browser's web socket does not say when it has room again, and a hidden window's timers are slow: both ways are used. */
  private watch(): void {
    this.poll = window.setInterval(() => this.look(), DRAIN_POLL_MS);
  }

  /** Tells once when a channel that was full has room again. */
  private look(): void {
    if (this.poll === null || (!this.over && this.buffered() > this.threshold)) return;
    this.stopWatching();
    if (!this.over) for (const cb of [...this.drains]) cb();
  }

  private stopWatching(): void {
    if (this.poll !== null) window.clearInterval(this.poll);
    this.poll = null;
  }

  private arrived(bytes: Bytes): void {
    if (this.over) return;
    if (!this.met) {
      if (bytes.length !== NONCE_BYTES + 1 || bytes[0] !== DOOR_VERSION) { this.close(); return; }
      this.met = true;
      const other = bytes.slice(1);
      if (this.side === 'gm') this.greet();
      this.agree(this.side === 'gm' ? makeSeal(this.secret, other, this.nonce, 'gm') : makeSeal(this.secret, this.nonce, other, 'player'));
      return;
    }
    const opening = this.sealed.then((seal) => seal.open(bytes));
    opening.catch(() => undefined);
    this.reading = this.reading.then(async () => {
      const message = await opening;
      if (this.over) return;
      if (message[0] === TEXT) this.onData(new TextDecoder().decode(message.subarray(1)));
      else if (message[0] === DATA) this.onData(message.slice(1).buffer);
    }).catch(() => this.close());
  }

  private end(): void {
    if (this.over) return;
    this.over = true;
    window.clearInterval(this.alive);
    this.stopWatching();
    for (const cb of [...this.closes]) cb();
    this.closes.clear();
  }
}

/** A player's two sealed sockets as one link. */
export class DoorLink implements PeerLink {
  readonly way = 'second' as const;
  private closed = false;
  private readonly closeListeners = new Set<() => void>();

  constructor(readonly remoteId: string, private readonly channels: Record<Channel, DoorChannel>, private readonly inbox: Inbox) {
    for (const [name, channel] of Object.entries(channels) as Array<[Channel, DoorChannel]>) {
      channel.onData = (data): void => { if (!this.closed) inbox.push(name, data); };
    }
    channels.control.onClose(() => this.close());
    // The GM's goodbye comes on the other socket, which may end a little later.
    channels.assets.onClose(() => { window.setTimeout(() => this.close(), GOODBYE_MS); });
  }

  send(channel: Channel, data: string | ArrayBuffer): void {
    if (!this.closed) this.channels[channel].send(data);
  }

  bufferedAmount(channel: Channel): number { return this.closed ? 0 : this.channels[channel].buffered(); }

  onDrain(channel: Channel, threshold: number, cb: () => void): Unsubscribe { return this.channels[channel].onDrain(threshold, cb); }

  onMessage(cb: (channel: Channel, data: unknown) => void): Unsubscribe {
    return this.inbox.subscribe((channel, data) => { if (!this.closed) cb(channel, data); });
  }

  onClose(cb: () => void): Unsubscribe {
    this.closeListeners.add(cb);
    return () => this.closeListeners.delete(cb);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const channel of Object.values(this.channels)) channel.close();
    for (const cb of [...this.closeListeners]) cb();
    this.closeListeners.clear();
  }
}
