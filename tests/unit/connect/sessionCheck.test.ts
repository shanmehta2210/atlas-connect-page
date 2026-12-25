import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ONLINE_SETTINGS } from '../../../src/app/online/onlineSettings';
import { buildOfPage, CONNECT_BUILD } from '../../../src/app/online/pageBuild';
import { checkedText, checkSession, findsAddress, signalingAddress, TRIED_ATLAS, type CheckDeps } from '../../../src/connect/sessionCheck';

const PAGE = `<head><meta name="connect-build" content="${CONNECT_BUILD}"></head>`;
const RELAY = { urls: 'turn:relay.example.org:443', username: 'user', credential: 'secret' };

const all = (more: Partial<CheckDeps> = {}): CheckDeps => ({
  settings: { ...DEFAULT_ONLINE_SETTINGS, playerPageUrl: 'https://page.example.org/', turnServers: [RELAY] },
  atlasVersion: TRIED_ATLAS,
  read: (url) => Promise.resolve({ status: 200, text: url.includes('page.example.org') ? PAGE : 'some-id' }),
  relay: () => Promise.resolve({ works: true, ms: 40 }),
  address: () => Promise.resolve(true),
  map: () => ({ name: 'Old mill', daggerheart: true, fear: true, duality: true }),
  campaign: () => Promise.resolve('Table one'),
  heroes: () => Promise.resolve([{ name: 'Ada', missing: null }, { name: 'Bo', missing: null }]),
  now: () => 0,
  ...more,
});
const wrong = async (more: Partial<CheckDeps>): Promise<string[]> => (await checkSession(all(more))).filter(({ mark }) => mark !== 'good').map(({ mark, text }) => `${mark}: ${text}`);

describe('the check before a session', () => {
  it('finds everything ready, and names the heroes with a sheet', async () => {
    const lines = await checkSession(all());
    expect(lines.filter(({ mark }) => mark !== 'good')).toEqual([]);
    expect(checkedText(lines)).toBe('Everything is ready.');
    expect(lines.map(({ text }) => text)).toContain('2 heroes have a sheet: Ada, Bo.');
    expect(JSON.stringify(lines)).not.toContain('secret');
  });

  it('says what is in the way of players, and what is only good to know', async () => {
    expect(await wrong({ read: () => Promise.reject(new Error('offline')) })).toEqual([
      'bad: The player page does not answer, so nobody can open the link.', 'bad: The server that brings players to you does not answer.',
    ]);
    expect(await wrong({ read: (url) => Promise.resolve({ status: url.includes('page') ? 404 : 200, text: '' }) })).toEqual(['bad: The player page is not there (404).']);
    expect(await wrong({ read: () => Promise.resolve({ status: 200, text: '<html></html>' }) })).toEqual(['look: The player page is older than this Connect, or another page.']);
    expect(await wrong({ read: () => Promise.resolve({ status: 200, text: PAGE.replace(CONNECT_BUILD, '2020-01-01') }) })).toEqual(['look: The player page is of another version than this Connect.']);
    expect(await wrong({ atlasVersion: '9.9.9' })).toEqual([`look: Atlas is 9.9.9; this Connect was tried with ${TRIED_ATLAS}.`]);
    expect(await wrong({ address: () => Promise.resolve(false) })).toEqual(['look: Your own network may block direct connections.']);
    expect(await wrong({ relay: () => Promise.resolve({ works: false, why: 'login' }) })).toEqual(['bad: Your relay does not accept its name and password.']);
    expect(await wrong({ settings: { ...DEFAULT_ONLINE_SETTINGS } })).toEqual(['look: The player page is older than this Connect, or another page.', 'look: There is no second way in and no relay.']);
    expect(await wrong({ map: () => null })).toEqual(['look: No map is open.']);
    expect(await wrong({ map: () => ({ name: 'Cave', daggerheart: false, fear: false, duality: false }) })).toEqual([]);
    expect(await wrong({ map: () => ({ name: 'Cave', daggerheart: true, fear: false, duality: true }) })).toEqual(['look: This map has no counter called "Fear".']);
    expect(await wrong({ campaign: () => Promise.resolve(null) })).toEqual(['look: No campaign will be played.']);
    expect(await wrong({ heroes: () => Promise.resolve([]) })).toEqual(['look: No token of your library is marked as a player character.']);
    expect(await wrong({ heroes: () => Promise.resolve([{ name: 'Ada', missing: 'template' }]) })).toEqual(['look: Ada has no sheet: the note\u2019s sheet template is not in your vault.']);
  });

  it('says whether the second way in will open', async () => {
    const settings = { ...DEFAULT_ONLINE_SETTINGS, playerPageUrl: 'https://page.example.org/', secondWay: true };
    expect(await wrong({ settings, tunnel: () => true })).toEqual([]);
    expect((await checkSession(all({ settings, tunnel: () => true }))).map(({ text }) => text)).toContainEqual(expect.stringContaining('second way in opens'));
    expect(await wrong({ settings, tunnel: () => false })).toEqual(['bad: The second way in is on, but its program "cloudflared" is not installed.']);
  });

  it('is content with one way through the relay, and goes on when one check breaks', async () => {
    const ways = [{ works: true, ms: 40 } as const, { works: false, why: 'silent' } as const];
    const settings = { ...all().settings, turnServers: [RELAY, { ...RELAY, urls: 'turn:relay.example.org:80' }] };
    expect(await wrong({ settings, relay: () => Promise.resolve(ways.shift()!) })).toEqual([]);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lines = await checkSession(all({ map: () => { throw new Error('gone'); } }));
    expect(lines.filter(({ mark }) => mark !== 'good').map(({ text }) => text)).toEqual(['Could not check the map.']);
    expect(checkedText(lines)).toBe('Ready to play. One thing to know:');
    vi.restoreAllMocks();
  });

  it('asks the signalling server that is set', () => {
    expect(signalingAddress(DEFAULT_ONLINE_SETTINGS.signaling)).toBe('https://0.peerjs.com/peerjs/id');
    expect(signalingAddress({ mode: 'custom', host: 'peer.example.org', port: 9000, path: '/table', key: 'k', secure: false })).toBe('http://peer.example.org:9000/table/k/id');
  });

  it('knows its own address from what the browser finds', async () => {
    const made: Array<{ onicecandidate: ((event: { candidate: { type?: string; candidate: string } | null }) => void) | null }> = [];
    const make = () => {
      const connection = { onicecandidate: null, createDataChannel: () => undefined, createOffer: () => Promise.resolve({}), setLocalDescription: () => Promise.resolve(), close: () => undefined };
      made.push(connection);
      return connection as unknown as RTCPeerConnection;
    };
    const found = findsAddress(make);
    made[0]!.onicecandidate!({ candidate: { candidate: 'candidate:1 1 udp 1 192.168.1.4 5000 typ host' } });
    made[0]!.onicecandidate!({ candidate: { candidate: 'candidate:2 1 udp 1 203.0.113.7 5000 typ srflx raddr 0.0.0.0' } });
    await expect(found).resolves.toBe(true);
    const none = findsAddress(make);
    made[1]!.onicecandidate!({ candidate: null });
    await expect(none).resolves.toBe(false);
  });

  it('is named in the page itself', () => {
    expect(buildOfPage(readFileSync('online-client/index.html', 'utf8'))).toBe(CONNECT_BUILD);
  });
});
