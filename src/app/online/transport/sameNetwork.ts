/**
 * Two devices beside each other: behind one router, or one of them the phone whose hotspot the other uses. The player's
 * browser does not say where in that network its device is. Chrome and Firefox on a computer name a host `<random>.local`,
 * only looked up by asking the whole network; Chrome on Android names the address of its way out, which for the phone that
 * gives the hotspot is the mobile network's. So the GM's computer cannot send first, and what comes in unasked its firewall
 * drops. What is left is the way out and in again through the outer network, which many do not offer. But the player's
 * device looks for the GM's computer to send to it, and so it stands in the computer's own list of neighbours a moment
 * later: `reachOut` tries those, at the ports the device named. The right one answers (every such packet carries the
 * connection's password), and the firewall lets the answer in.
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
/** A player who is not known to be beside the GM's computer gets in within this, or may be so all the same. */
const LOOKS_BEFORE_ANYONE = 2;
/** A connection not made by then is given up (`LINK_OPEN_TIMEOUT_MS`). */
const LOOKS = 36;
/** More than a house has; each is a few packets. */
const MOST = 48;

/** Tries this computer's neighbours for a player's device beside it, while their connection is looking for a way. */
export function reachOut(pc: RTCPeerConnection, neighbours: Neighbours): void {
  const tried = new Set<string>();
  let looks = 0;
  const look = (): void => {
    if ((pc.iceConnectionState !== 'new' && pc.iceConnectionState !== 'checking') || (looks += 1) > LOOKS) return;
    window.setTimeout(look, LOOK_EVERY_MS);
    // The outside addresses tell most of those behind one router. A phone giving a hotspot has one of its own.
    if (!pc.remoteDescription || (looks <= LOOKS_BEFORE_ANYONE && !shareNetwork(pc))) return;
    const ports = new Set(candidatesOf(pc.remoteDescription.sdp).filter(({ type }) => type === 'host').map(({ port }) => port));
    for (const address of neighbours()) {
      for (const port of ports) {
        const way = `${address}:${port}`;
        if (tried.has(way) || tried.size >= MOST) continue;
        tried.add(way);
        pc.addIceCandidate({ candidate: `candidate:${1000 + tried.size} 1 udp 2113937151 ${address} ${port} typ host`, sdpMid: '0', sdpMLineIndex: 0 }).catch(() => undefined);
      }
    }
  };
  look();
}
