/**
 * The GM's end of the second way in: sockets arrive, prove that they hold the join link's secret, and two of them (a
 * link's control and assets channels) become a player's link. Who may play is asked after that, as for every link.
 */
import { DoorChannel, DoorLink, type DoorSocket } from './doorLink';
import { Inbox } from './peerLink';
import type { Channel, PeerLink } from './types';

/** How long a socket may take to become part of a link. */
export const DOOR_GREETING_MS = 10_000;
/** Sockets that are no link yet, tolerated at once. */
const MAX_WAITING = 32;
export const WELCOME = 'welcome';

/** What a player's socket says first: which link and channel it is, or that it only asks whether anyone is there. */
export type DoorHello = { link: string; channel: Channel } | { probe: true };

export function readHello(data: unknown): DoorHello | null {
  if (typeof data !== 'string' || data.length > 200) return null;
  try {
    const { link, channel, probe } = JSON.parse(data) as Record<string, unknown>;
    if (probe === true) return { probe };
    if (typeof link !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(link) || (channel !== 'control' && channel !== 'assets')) return null;
    return { link, channel };
  } catch {
    return null;
  }
}

export interface DoorHost {
  arrived(socket: DoorSocket): void;
  close(): void;
}

export function createDoorHost(secret: Uint8Array<ArrayBuffer>, onLink: (link: PeerLink) => void): DoorHost {
  const waiting = new Set<DoorChannel>();
  const halves = new Map<string, { channel: Channel; door: DoorChannel }>();
  const links = new Set<PeerLink>();
  let closed = false;

  const pair = (id: string, channel: Channel, door: DoorChannel): void => {
    const half = halves.get(id);
    if (!half) {
      halves.set(id, { channel, door });
      door.onClose(() => { if (halves.get(id)?.door === door) halves.delete(id); });
      return;
    }
    if (half.channel === channel) { door.close(); return; }
    halves.delete(id);
    waiting.delete(half.door);
    waiting.delete(door);
    const channels = { [half.channel]: half.door, [channel]: door } as Record<Channel, DoorChannel>;
    const link = new DoorLink(`door-${id}`, channels, new Inbox());
    links.add(link);
    link.onClose(() => links.delete(link));
    half.door.send(WELCOME);
    door.send(WELCOME);
    onLink(link);
  };

  return {
    arrived: (socket) => {
      if (closed || waiting.size >= MAX_WAITING) { socket.close(); return; }
      const door: DoorChannel = new DoorChannel(socket, secret, 'gm', (data) => {
        const hello = readHello(data);
        // One greeting each: nothing else is heard before the other half is there.
        door.onData = (): void => door.close();
        if (!hello) door.close();
        else if ('probe' in hello) { door.send(WELCOME); door.close(); } else pair(hello.link, hello.channel, door);
      });
      waiting.add(door);
      const timer = window.setTimeout(() => { if (waiting.has(door)) door.close(); }, DOOR_GREETING_MS);
      door.onClose(() => { window.clearTimeout(timer); waiting.delete(door); });
    },
    close: () => {
      closed = true;
      for (const door of [...waiting]) door.close();
      for (const link of [...links]) link.close();
    },
  };
}
