/**
 * What a player's own network does with direct connections, looked at once joining has failed: the browser asks two
 * public servers what its address looks like from outside. No answer means that nothing but web pages gets through; two
 * different answers for one connection, that the network gives it a new address for everyone it talks to, so nobody can
 * be told which. Shared with the web page.
 */
import { DEFAULT_STUN, SECOND_STUN } from '../onlineSettings';

export type NetworkSight = 'closed' | 'changing' | 'open';

/** How long both servers have to answer. */
export const SIGHT_MS = 5_000;

/** From the outside ports a connection was given. Browsers hide the inside one it had, so they are told apart by the outside address. */
export function sightOf(candidates: ReadonlyArray<Pick<RTCIceCandidate, 'type' | 'address' | 'port' | 'relatedPort' | 'candidate'>>): NetworkSight {
  const outside = new Map<string, Set<number>>();
  // An address of the newer kind (IPv6) is the same outside as inside, and needs no server to be found.
  let direct = false;
  for (const { type, address, port, relatedPort, candidate } of candidates) {
    if (type === 'host' && /\s[23][0-9a-f]{3}:[0-9a-f:]+\s/i.test(candidate)) direct = true;
    if (type !== 'srflx' || port === null) continue;
    const place = `${address ?? ''} ${relatedPort ?? 0}`;
    outside.set(place, (outside.get(place) ?? new Set()).add(port));
  }
  if (outside.size === 0) return direct ? 'open' : 'closed';
  return [...outside.values()].some((ports) => ports.size > 1) ? 'changing' : 'open';
}

export function networkSight(make: (configuration: RTCConfiguration) => RTCPeerConnection = (configuration) => new RTCPeerConnection(configuration)): Promise<NetworkSight | null> {
  return new Promise((resolve) => {
    let connection: RTCPeerConnection;
    try {
      connection = make({ iceServers: [{ urls: DEFAULT_STUN }, { urls: SECOND_STUN }] });
    } catch {
      // A browser without direct connections at all, or one told not to make any.
      resolve(null);
      return;
    }
    const found: RTCIceCandidate[] = [];
    const end = (): void => {
      window.clearTimeout(timer);
      connection.onicecandidate = null;
      connection.close();
      resolve(sightOf(found));
    };
    const timer = window.setTimeout(end, SIGHT_MS);
    connection.onicecandidate = ({ candidate }) => { if (candidate) found.push(candidate); else end(); };
    connection.createDataChannel('sight');
    connection.createOffer().then((offer) => connection.setLocalDescription(offer)).catch(end);
  });
}

const HOTSPOT = "Your phone's hotspot mostly works.";
const SIGHT_TEXTS: Readonly<Record<NetworkSight, string>> = {
  closed: `This network lets only web pages through, or a VPN or a browser add-on holds direct connections back. ${HOTSPOT}`,
  changing: `This network gives every connection another address, so your GM's computer cannot find yours. ${HOTSPOT}`,
  open: 'This network lets direct connections through, so what blocks them may be on your GM\'s side.',
};
/** What the page adds to "could not connect"; nothing where it could not look. */
export const sightText = (sight: NetworkSight | null): string => (sight ? ` ${SIGHT_TEXTS[sight]}` : '');
