/**
 * Whether the relays a GM set up (Connect's "Relay (TURN) servers") would let a player in: each is asked for a place, as
 * a player's browser asks it, over the way its address names. Nothing passes through it, and no player is involved.
 */
import type { TurnServer } from '../app/online/onlineSettings';

/** How long a relay may take to answer. */
export const RELAY_CHECK_MS = 10_000;

export type RelayAnswer =
  | { works: true; ms: number }
  /** `login`: it answered, and does not know this name and password. `silent`: it did not answer from this network. */
  | { works: false; why: 'login' | 'silent' | 'address' };

type MakeConnection = (configuration: RTCConfiguration) => RTCPeerConnection;

/** What the relay said, for a browser's error codes: a login it does not know is 401 by the book, 400 from some. */
const isLogin = (code: number): boolean => code === 400 || code === 401 || code === 403;

export function checkRelay({ urls, username, credential }: TurnServer, make: MakeConnection = (configuration) => new RTCPeerConnection(configuration)): Promise<RelayAnswer> {
  return new Promise((resolve) => {
    const start = performance.now();
    let connection: RTCPeerConnection;
    try {
      connection = make({ iceServers: [{ urls, username, credential }], iceTransportPolicy: 'relay' });
    } catch {
      resolve({ works: false, why: 'address' });
      return;
    }
    let login = false;
    const end = (answer: RelayAnswer): void => {
      window.clearTimeout(timer);
      connection.onicecandidate = null;
      connection.onicecandidateerror = null;
      connection.close();
      resolve(answer);
    };
    const no = (): void => end({ works: false, why: login ? 'login' : 'silent' });
    const timer = window.setTimeout(no, RELAY_CHECK_MS);
    connection.onicecandidateerror = (event) => { login ||= isLogin(event.errorCode); };
    connection.onicecandidate = ({ candidate }) => {
      if (!candidate) no();
      else if (candidate.type === 'relay' || / typ relay /.test(candidate.candidate)) end({ works: true, ms: Math.round(performance.now() - start) });
    };
    connection.createDataChannel('check');
    connection.createOffer().then((offer) => connection.setLocalDescription(offer)).catch(no);
  });
}

/** One line for each relay: "turn:relay.example.org:443 works (120 ms)". */
export function relayAnswerText({ urls }: TurnServer, answer: RelayAnswer): string {
  if (answer.works) return `${urls} works (${answer.ms} ms)`;
  switch (answer.why) {
    case 'login': return `${urls} does not accept this name and password`;
    case 'address': return `${urls} is no relay address`;
    default: return `${urls} did not answer`;
  }
}

/** What all of them together mean for the GM. */
export function relaysText(answers: readonly RelayAnswer[]): string {
  if (answers.some((answer) => answer.works)) return 'Players can get in this way. It holds for the next session you start: its join link is a new one.';
  if (answers.some((answer) => !answer.works && answer.why === 'login')) return 'Copy the name and password again from your relay. A new one can take two minutes until it works.';
  return 'None of them works from here.';
}
