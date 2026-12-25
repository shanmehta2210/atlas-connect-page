/**
 * Both ways into a session together. The direct one (PeerJS) comes first: nobody stands between the player and the GM,
 * and it is the quickest. The second (`doorClient.ts`), where the GM has one open, is tried when the direct one takes
 * long or fails, and first by a player who got in by it before.
 */
import { connectByDoor, type DoorAddress } from './doorClient';
import { peerHostId, TransportFailure } from './peerOptions';
import { PLAYER_BLOCKED, SAME_NETWORK, type ClientTransport, type HostTransport, type PeerLink, type TransportError, type Unsubscribe } from './types';

/** How long the first way has to itself: a direct connection that works is mostly there within two seconds. */
export const HEAD_START_MS = 4_000;
/** The direct way tells of a player it could not let in this long after they knocked; by then they may be in by the other. */
export const BLOCKED_TOLD_MS = 20_000;

type Way = 'direct' | 'door';

export function clientByBothWays(direct: ClientTransport, door: DoorAddress | null, byDoor: typeof connectByDoor = connectByDoor): ClientTransport {
  if (!door) return direct;
  let first: Way = 'direct';
  const open = (way: Way, hostId: string, signal: AbortSignal): Promise<PeerLink> => (way === 'direct' ? direct.connect(hostId, signal) : byDoor(door, signal));
  return {
    connect: (hostId, signal) => new Promise((resolve, reject) => {
      const second: Way = first === 'direct' ? 'door' : 'direct';
      const off: Record<Way, AbortController> = { direct: new AbortController(), door: new AbortController() };
      const failed: Partial<Record<Way, unknown>> = {};
      let settled = false;
      let both = false;
      const settle = (): void => {
        settled = true;
        window.clearTimeout(timer);
      };
      const go = (way: Way): void => {
        open(way, hostId, off[way].signal).then((link) => {
          if (settled) { link.close(); return; }
          settle();
          first = way;
          off[way === 'direct' ? 'door' : 'direct'].abort();
          resolve(link);
        }, (error: unknown) => {
          failed[way] = error;
          if (settled) return;
          if (!('direct' in failed && 'door' in failed)) { goSecond(); return; }
          settle();
          // The direct way knows more about what is wrong: nobody hosts, the same wifi.
          reject(failed.direct instanceof Error ? failed.direct : new TransportFailure('unreachable', String(failed.direct)));
        });
      };
      const goSecond = (): void => {
        if (both || settled) return;
        both = true;
        go(second);
      };
      const timer = window.setTimeout(goSecond, HEAD_START_MS);
      signal?.addEventListener('abort', () => {
        if (settled) return;
        settle();
        off.direct.abort();
        off.door.abort();
        reject(new TransportFailure('aborted', 'Not needed any more'));
      }, { once: true });
      go(first);
    }),
  };
}

/** A second way in that is open (`openDoor.ts`). */
export interface OpenDoor {
  readonly address: DoorAddress;
  onLink(cb: (link: PeerLink) => void): Unsubscribe;
  /** It closed by itself, while the session runs. */
  onClosed(cb: () => void): Unsubscribe;
  close(): void;
}

/** Told a host: the second way in is no longer open. */
export const DOOR_CLOSED = 'door-closed';

/**
 * Hosts by the direct way and by the second one, if there is one. A session can start with either of them alone; with
 * neither it cannot, for the reason the direct one gives.
 */
export async function hostByBothWays(direct: Promise<HostTransport>, opening: Promise<OpenDoor | null>): Promise<HostTransport> {
  const [peer, way] = await Promise.allSettled([direct, opening]);
  const door = way.status === 'fulfilled' ? way.value : null;
  if (!door) {
    if (peer.status === 'fulfilled') return peer.value;
    throw peer.reason;
  }
  const host = peer.status === 'fulfilled' ? peer.value : null;
  let letIn = -Infinity;
  const stops = [door.onLink(() => { letIn = performance.now(); })];
  return {
    id: host?.id ?? peerHostId(),
    door: door.address,
    onConnection: (cb) => {
      const both = [host?.onConnection(cb), door.onLink(cb)];
      return () => { for (const stop of both) stop?.(); };
    },
    onError: (cb) => {
      const hear = (error: TransportError): void => {
        const blocked = error.code === PLAYER_BLOCKED || error.code === SAME_NETWORK;
        if (!blocked || performance.now() - letIn > BLOCKED_TOLD_MS) cb(error);
      };
      const both = [host?.onError(hear), door.onClosed(() => cb(new TransportFailure(DOOR_CLOSED, 'The second way in closed')))];
      // Told once the session has started, which forgets what went wrong before.
      const late = host ? undefined : window.setTimeout(() => cb(new TransportFailure('network', 'The server that brings players to you does not answer: they come in by the second way.')), 0);
      return () => {
        window.clearTimeout(late);
        for (const stop of both) stop?.();
      };
    },
    close: () => {
      for (const stop of stops) stop();
      host?.close();
      door.close();
    },
  };
}
