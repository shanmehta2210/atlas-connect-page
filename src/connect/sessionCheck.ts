/**
 * The check a GM runs before a session: whether players can open the page and find this Obsidian, whether the game's
 * own pieces (the Fear counter, the players' dice, the campaign, each hero's note) are where Connect reads them, and
 * whether this Atlas is the one it was tried with. Each answer is one line that says what to do about it. Nothing is
 * changed and no session is started.
 */
import { DEFAULT_STUN, SECOND_STUN, type OnlineSettings, type TurnServer } from '../app/online/onlineSettings';
import { buildOfPage, CONNECT_BUILD } from '../app/online/pageBuild';
import { checkRelay, relayAnswerText, type RelayAnswer } from './relayCheck';

/** The Atlas this Connect was last tried with, from its start screen to a player's roll. */
export const TRIED_ATLAS = '0.24.0';

/** `good`: nothing to do. `look`: it works, and there is something to know. `bad`: players will notice. */
export type CheckMark = 'good' | 'look' | 'bad';

export interface CheckLine {
  mark: CheckMark;
  text: string;
  /** What to do about it. */
  hint?: string;
}

/** A hero as the GM's library has them: a token marked as a player character. */
export interface CheckedHero {
  name: string;
  /** What of their sheet is missing; null where it is all there. */
  missing: 'link' | 'note' | 'template' | null;
}

export interface CheckDeps {
  settings: Pick<OnlineSettings, 'signaling' | 'turnServers' | 'playerPageUrl'> & Partial<Pick<OnlineSettings, 'secondWay'>>;
  atlasVersion: string | null;
  /** Reads a web page; throws where it does not answer. */
  read: (url: string) => Promise<{ status: number; text: string }>;
  relay?: (server: TurnServer) => Promise<RelayAnswer>;
  /** Whether the program the second way in needs is installed. */
  tunnel?: () => boolean;
  /** Whether this computer finds its own address on the internet. */
  address?: () => Promise<boolean>;
  /** The map open in Atlas now, and what is on it; null where none is open. */
  map: () => { name: string; daggerheart: boolean; fear: boolean; duality: boolean } | null;
  /** The campaign that will be played; null for none. */
  campaign: () => Promise<string | null>;
  heroes: () => Promise<CheckedHero[]>;
  now?: () => number;
}

/** How long a server may take to answer. */
export const ANSWER_MS = 10_000;

function within<T>(promise: Promise<T>, ms = ANSWER_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('no answer')), ms);
    promise.then(resolve, reject).finally(() => window.clearTimeout(timer));
  });
}

/** Where the signalling server says that it is there: PeerJS servers give out ids at this address. */
export function signalingAddress({ mode, host, port, path, key, secure }: OnlineSettings['signaling']): string {
  if (mode !== 'custom' || !host) return 'https://0.peerjs.com/peerjs/id';
  return `${secure ? 'https' : 'http'}://${host}:${port}${path.endsWith('/') ? path : `${path}/`}${key}/id`;
}

/** Asks the public STUN server, as a player's connection does, what this computer's address looks like from outside. */
export function findsAddress(make: (configuration: RTCConfiguration) => RTCPeerConnection = (configuration) => new RTCPeerConnection(configuration)): Promise<boolean> {
  return new Promise((resolve) => {
    let connection: RTCPeerConnection;
    try {
      connection = make({ iceServers: [{ urls: DEFAULT_STUN }, { urls: SECOND_STUN }] });
    } catch {
      resolve(false);
      return;
    }
    const end = (found: boolean): void => {
      window.clearTimeout(timer);
      connection.onicecandidate = null;
      connection.close();
      resolve(found);
    };
    const timer = window.setTimeout(() => end(false), ANSWER_MS);
    connection.onicecandidate = ({ candidate }) => {
      if (!candidate) end(false);
      else if (candidate.type === 'srflx' || / typ srflx /.test(candidate.candidate)) end(true);
    };
    connection.createDataChannel('check');
    connection.createOffer().then((offer) => connection.setLocalDescription(offer)).catch(() => end(false));
  });
}

const good = (text: string): CheckLine => ({ mark: 'good', text });
const look = (text: string, hint?: string): CheckLine => ({ mark: 'look', text, ...(hint ? { hint } : {}) });
const bad = (text: string, hint?: string): CheckLine => ({ mark: 'bad', text, ...(hint ? { hint } : {}) });

function atlasLine(version: string | null): CheckLine {
  if (version === TRIED_ATLAS) return good(`Atlas ${version}, the one this Connect was tried with.`);
  return look(`Atlas is ${version ?? 'of an unknown version'}; this Connect was tried with ${TRIED_ATLAS}.`, 'Start a session and join it yourself on your phone before the others come.');
}

async function pageLine({ settings, read }: CheckDeps): Promise<CheckLine> {
  let page: { status: number; text: string };
  try {
    page = await within(read(settings.playerPageUrl));
  } catch {
    return bad('The player page does not answer, so nobody can open the link.', 'Check your own connection, and the address under "Player page" in the settings.');
  }
  if (page.status !== 200) return bad(`The player page is not there (${page.status}).`, 'Check the address under "Player page" in the settings.');
  const build = buildOfPage(page.text);
  if (build === CONNECT_BUILD) return good('The player page is online and fits this Connect.');
  return look(build ? 'The player page is of another version than this Connect.' : 'The player page is older than this Connect, or another page.', 'Players can join, but some of their buttons may do nothing. Publish the page that belongs to this Connect.');
}

async function signalingLine({ settings, read, now = () => performance.now() }: CheckDeps): Promise<CheckLine> {
  const start = now();
  try {
    const { status } = await within(read(signalingAddress(settings.signaling)));
    if (status === 200) return good(`The server that brings players to you answers (${Math.round(now() - start)} ms).`);
  } catch { /* no answer: said below */ }
  return bad('The server that brings players to you does not answer.', 'New players cannot join until it does. Try again in a few minutes.');
}

async function addressLine({ address }: CheckDeps): Promise<CheckLine | null> {
  if (!address) return null;
  return await address() ? good('Your network lets players connect to you directly.')
    : look('Your own network may block direct connections.', 'Players then need the second way in, or a relay (both in the settings).');
}

async function relayLines({ settings, relay = checkRelay, tunnel = () => true }: CheckDeps): Promise<CheckLine[]> {
  const { turnServers } = settings;
  const { secondWay } = settings;
  if (secondWay && !tunnel()) return [bad('The second way in is on, but its program "cloudflared" is not installed.', 'Install it, or switch the second way in off in the settings.')];
  const second = secondWay ? [good('A second way in opens with the session, for players whose network blocks direct connections.')] : [];
  if (turnServers.length === 0) return second.length > 0 ? second : [look('There is no second way in and no relay.', 'Most players do not need them. One whose network blocks direct connections cannot get in without: switch on "Second way in" in the settings.')];
  const answers = await Promise.all(turnServers.map((server) => relay(server)));
  const works = answers.filter((answer) => answer.works).length;
  if (works === turnServers.length) return [...second, good(works === 1 ? `Your relay ${relayAnswerText(turnServers[0]!, answers[0]!)}.` : `All ${works} addresses of your relay work.`)];
  // One way that works is enough for a player.
  if (works > 0) return [...second, good(`Your relay works by ${works} of its ${turnServers.length} addresses.`)];
  const login = answers.some((answer) => !answer.works && answer.why === 'login');
  return [...second, bad(login ? 'Your relay does not accept its name and password.' : 'Your relay does not answer.', 'Copy it again from your relay\u2019s page into "Relay (TURN) servers" in the settings.')];
}

function mapLines(map: ReturnType<CheckDeps['map']>): CheckLine[] {
  if (!map) return [look('No map is open.', 'Open the map you start on and check again: the dice and the counter of Fear are read from it.')];
  const lines = [good(`The map "${map.name}" is open.`)];
  if (!map.daggerheart) return lines;
  lines.push(map.duality ? good('Players roll Hope and Fear; you keep your own dice.') : look('Players roll the same dice as you.'));
  lines.push(map.fear ? good('Your counter "Fear" is there: players\u2019 rolls with Fear raise it.')
    : look('This map has no counter called "Fear".', 'Players\u2019 rolls with Fear then raise nothing. Add a counter with that name.'));
  return lines;
}

const MISSING: Readonly<Record<NonNullable<CheckedHero['missing']>, string>> = {
  link: 'no note is linked to the token',
  note: 'the linked note is not there',
  template: 'the note\u2019s sheet template is not in your vault',
};

function heroLines(heroes: readonly CheckedHero[]): CheckLine[] {
  if (heroes.length === 0) return [look('No token of your library is marked as a player character.', 'Right-click a hero\u2019s token in the library and choose "Make player character"; link the hero\u2019s note to it.')];
  const ready = heroes.filter(({ missing }) => missing === null);
  return [
    ...(ready.length > 0 ? [good(`${ready.length === 1 ? 'One hero has' : `${ready.length} heroes have`} a sheet: ${ready.map(({ name }) => name).join(', ')}.`)] : []),
    ...heroes.flatMap(({ name, missing }) => (missing ? [look(`${name} has no sheet: ${MISSING[missing]}.`)] : [])),
  ];
}

const campaignLine = (name: string | null): CheckLine => (name === null
  ? look('No campaign will be played.', 'What players mark then stays on the map they are on. Make one in Atlas, or choose it in Connect\u2019s settings.')
  : good(`The campaign "${name}" keeps heroes\u2019 values on every map.`));

/** One check that goes wrong is a line of its own; the others still say what they found. */
async function guarded(what: string, lines: () => Promise<CheckLine[]> | CheckLine[]): Promise<CheckLine[]> {
  try {
    return await lines();
  } catch (error) {
    console.warn(`[Atlas VTT Connect] The check of ${what} went wrong:`, error);
    return [look(`Could not check ${what}.`)];
  }
}

/** Every line, in the order a GM can act on them. */
export async function checkSession(deps: CheckDeps): Promise<CheckLine[]> {
  const found = await Promise.all([
    guarded('Atlas\u2019s version', () => [atlasLine(deps.atlasVersion)]),
    guarded('the player page', async () => [await pageLine(deps)]),
    guarded('the server for joining', async () => [await signalingLine(deps)]),
    guarded('your network', async () => [await addressLine(deps)].filter((line) => line !== null)),
    guarded('the relay', () => relayLines(deps)),
    guarded('the map', () => mapLines(deps.map())),
    guarded('the campaign', async () => [campaignLine(await deps.campaign())]),
    guarded('the heroes', async () => heroLines(await deps.heroes())),
  ]);
  return found.flat();
}

/** All of it in a sentence. */
export function checkedText(lines: readonly CheckLine[]): string {
  const wrong = lines.filter(({ mark }) => mark === 'bad').length;
  const toLook = lines.filter(({ mark }) => mark === 'look').length;
  if (wrong > 0) return wrong === 1 ? 'One thing is in the way.' : `${wrong} things are in the way.`;
  return toLook === 0 ? 'Everything is ready.' : `Ready to play. ${toLook === 1 ? 'One thing' : `${toLook} things`} to know:`;
}
