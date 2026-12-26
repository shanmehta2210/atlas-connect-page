/**
 * How the online sessions reach each other. The sessions only know these
 * interfaces; PeerJS (PeerTransport) and tests (MemoryTransport) provide them.
 */
import type { DoorAddress } from './doorClient';

export type Channel = 'control' | 'assets';
export type Unsubscribe = () => void;

export interface TransportError {
  /** `unavailable-id`, `unreachable`, `network`, `server-error`, `timeout`, … */
  code: string;
  message: string;
}

/** Told a host: a player knocked, and no connection between the two opened. */
export const PLAYER_BLOCKED = 'player-blocked';
/** Told either end: no connection opened, though both stand behind one router (the same wifi). */
export const SAME_NETWORK = 'same-network';
/** Told a client: nobody hosts under this id. */
export const NOBODY_HOSTS = 'peer-unavailable';

/** How a player's messages go: straight, over a relay (TURN), by the second way in, or nowhere (the GM's own pane). */
export type LinkWay = 'direct' | 'relay' | 'second' | 'here';

/** One player's connection, both channels. */
export interface PeerLink {
  readonly remoteId: string;
  /** The way it goes now, where the link can say. */
  readonly way?: LinkWay | undefined;
  /** Sending on a closed link does nothing. */
  send(channel: Channel, data: string | ArrayBuffer): void;
  /** Bytes sent on `channel` that have not left this side yet; 0 once closed. */
  bufferedAmount(channel: Channel): number;
  /**
   * Calls `cb` each time `channel`'s buffer drains to `threshold` bytes or less
   * (WebRTC's `bufferedamountlow`). One threshold per channel: the last call sets it.
   */
  onDrain(channel: Channel, threshold: number, cb: () => void): Unsubscribe;
  onMessage(cb: (channel: Channel, data: unknown) => void): Unsubscribe;
  /** Called once, when either end closes. */
  onClose(cb: () => void): Unsubscribe;
  close(): void;
}

export interface HostTransport {
  readonly id: string;
  /** The session's second way in, for its join link; none without one. */
  readonly door?: DoorAddress;
  onConnection(cb: (link: PeerLink) => void): Unsubscribe;
  onError(cb: (error: TransportError) => void): Unsubscribe;
  close(): void;
}

export interface ClientTransport {
  /** Must settle (resolve or reject) within a bounded time; PlayerSession relies on it for its give-up. `signal` calls it off. */
  connect(hostId: string, signal?: AbortSignal): Promise<PeerLink>;
}

/** One channel of a link, for code that must reach nothing else of it (the image server). */
export interface ChannelPort {
  send(data: string | ArrayBuffer): void;
  bufferedAmount(): number;
  onDrain(threshold: number, cb: () => void): Unsubscribe;
  /** The link closed: this port is dead. */
  onClose(cb: () => void): Unsubscribe;
}
