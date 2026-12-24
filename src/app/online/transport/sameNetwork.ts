/**
 * Two devices behind one router. Each tells the other its own address in the house and the router's outside one. A
 * browser hides the first (Chrome and Firefox say `<random>.local`, a name only looked up by asking the whole network),
 * so where the router does not pass such questions on, the GM's computer never learns where the player's device is and
 * cannot send first; and what comes in unasked its firewall drops. What is left is the way out and in again through the
 * router, which many do not offer. But the player's device looks for the GM's computer to send to it, and so it stands
 * in the computer's own list of neighbours a moment later: `reachOut` tries those, at the port the device named. The
 * right one answers (every such packet carries the connection's password), and the firewall lets the answer in.
 */

/** Addresses of devices this computer has just heard from in its own network. */
export type Neighbours = () => readonly string[];

interface Candidate {
  address: string;
  port: number;
  type: string;
}

/** The UDP candidates of a description. */
export function candidatesOf(sdp: string | undefined): Candidate[] {
  return [...(sdp ?? '').matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (\w+)/gim)].map(([, address, port, type]) => ({ address: address!, port: Number(port), type: type! }));
}

/** Whether both descriptions name the same outside address: the two devices stand behind one router. */
export function shareNetwork(pc: Pick<RTCPeerConnection, 'localDescription' | 'remoteDescription'>): boolean {
  const outside = (description: RTCSessionDescription | null): string[] => candidatesOf(description?.sdp).filter(({ type }) => type === 'srflx').map(({ address }) => address);
  const own = outside(pc.localDescription);
  return outside(pc.remoteDescription).some((address) => own.includes(address));
}

const LOOK_EVERY_MS = 400;
/** A connection not made by then is given up (`LINK_OPEN_TIMEOUT_MS`). */
const LOOKS = 36;
/** More than a house has; each is a few packets. */
const MOST = 48;

/** Tries this computer's neighbours for a player's device in the same network, while their connection is looking for a way. */
export function reachOut(pc: RTCPeerConnection, neighbours: Neighbours): void {
  const tried = new Set<string>();
  let looks = 0;
  const look = (): void => {
    if ((pc.iceConnectionState !== 'new' && pc.iceConnectionState !== 'checking') || (looks += 1) > LOOKS) return;
    window.setTimeout(look, LOOK_EVERY_MS);
    if (!pc.remoteDescription || !shareNetwork(pc)) return;
    const hidden = candidatesOf(pc.remoteDescription.sdp).filter(({ address, type }) => type === 'host' && address.endsWith('.local'));
    for (const address of neighbours()) {
      for (const { port } of hidden) {
        const way = `${address}:${port}`;
        if (tried.has(way) || tried.size >= MOST) continue;
        tried.add(way);
        pc.addIceCandidate({ candidate: `candidate:${1000 + tried.size} 1 udp 2113937151 ${address} ${port} typ host`, sdpMid: '0', sdpMLineIndex: 0 }).catch(() => undefined);
      }
    }
  };
  look();
}
