/** Opens the second way in for one session: a listener on this computer, a tunnel to it, and a secret for the join link. */
import { createDoorHost } from '../../app/online/transport/doorHost';
import { randomBytes, SECRET_BYTES, secretText } from '../../app/online/transport/doorSeal';
import { knock, type DoorAddress } from '../../app/online/transport/doorClient';
import type { PeerLink } from '../../app/online/transport/types';
import type { OpenDoor } from '../../app/online/transport/waysIn';
import { nodeParts, type NodeParts } from './nodeParts';
import { findTunnelProgram, openTunnel } from './tunnel';
import { listenForDoors } from './webSocketServer';

export const NO_PROGRAM_TEXT = 'The program "cloudflared" is not installed on this computer.';

/** Whether the program the second way in needs is here. */
export function canOpenDoor(node: NodeParts | null = nodeParts()): boolean {
  return node !== null && findTunnelProgram(node) !== null;
}

/** Rejects with a sentence for the GM. */
export async function openDoor(node: NodeParts | null = nodeParts()): Promise<OpenDoor> {
  const program = node && findTunnelProgram(node);
  if (!node || !program) throw new Error(NO_PROGRAM_TEXT);
  const secret = randomBytes(SECRET_BYTES);
  const listeners = new Set<(link: PeerLink) => void>();
  const host = createDoorHost(secret, (link) => { for (const cb of [...listeners]) cb(link); });
  const server = await listenForDoors(node, (socket) => host.arrived(socket));
  try {
    const tunnel = await openTunnel(node, program, server.port);
    let over = false;
    return {
      address: { host: tunnel.host, secret: secretText(secret) },
      onLink: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
      onClosed: (cb) => {
        let heard = true;
        tunnel.onEnded(() => { if (heard && !over) cb(); });
        return () => { heard = false; };
      },
      close: () => {
        if (over) return;
        over = true;
        listeners.clear();
        host.close();
        server.close();
        // The players' goodbye leaves through the tunnel first.
        window.setTimeout(() => tunnel.close(), 500);
      },
    };
  } catch (error) {
    server.close();
    throw error;
  }
}

/** A new address is not known everywhere at once: how long to wait before the first knock, and between two. */
const KNOCK_AFTER_MS = 4_000;
const KNOCKS = 6;

/** Knocks at an open door from outside, as a player does, until it answers: how long the answer takes, or null for none. */
export async function doorAnswers(address: DoorAddress, wanted: () => boolean = () => true, ask: (door: DoorAddress) => Promise<number> = knock): Promise<number | null> {
  for (let tries = 0; tries < KNOCKS; tries++) {
    await new Promise((resolve) => { window.setTimeout(resolve, KNOCK_AFTER_MS); });
    if (!wanted()) return null;
    try {
      return await ask(address);
    } catch { /* not yet */ }
  }
  return null;
}

/** Opens a second way in, knocks at it and closes it again: a sentence for the GM. */
export async function tryDoor(open: () => Promise<OpenDoor> = openDoor, answers: typeof doorAnswers = doorAnswers): Promise<{ works: boolean; text: string }> {
  let door: OpenDoor;
  try {
    door = await open();
  } catch (error) {
    return { works: false, text: `The second way in did not open: ${error instanceof Error ? error.message : String(error)}` };
  }
  const ms = await answers(door.address);
  door.close();
  return ms === null ? { works: false, text: 'The second way in opened, but nothing came through it from outside. Try again in a few minutes.' }
    : { works: true, text: `The second way in works (${ms} ms). It opens by itself with every session you start.` };
}
