import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GmSession, type SessionPlayer } from '../../../src/app/online/GmSession';
import { SESSION_LIMITS } from '../../../src/app/online/gmSessionTypes';
import { PlayerSession } from '../../../src/app/online/PlayerSession';
import { MusicSender } from '../../../src/app/online/music/MusicSender';
import type { MusicSink } from '../../../src/app/online/music/captureMusic';
import { packMusic, unpackMusic } from '../../../src/app/online/music/musicWire';
import { MUSIC_LEAD, MusicSchedule } from '../../../src/app/online/page/musicSchedule';
import { DEFAULT_MUSIC_VOLUME, loadMusicVolume, saveMusicVolume } from '../../../src/app/online/page/musicVolumeStore';
import { MemoryNetwork, type MemoryLink } from '../../fake/MemoryTransport';

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);

describe('a message of music', () => {
  it('comes out as it went in', () => {
    const chunk = { stream: 65_535, first: 4_000_000_000, packets: [bytes(1), bytes(2, 3), new Uint8Array(1500).fill(9)] };
    expect(unpackMusic(packMusic(chunk))).toEqual(chunk);
    expect(unpackMusic(new Uint8Array(packMusic(chunk)))).toEqual(chunk);
  });

  it('is read whole or not at all', () => {
    const good = new Uint8Array(packMusic({ stream: 1, first: 0, packets: [bytes(1, 2, 3), bytes(4)] }));
    for (let length = 0; length < good.length; length += 1) {
      const cut = unpackMusic(good.slice(0, length));
      // Only a cut between two packets leaves a message that is one.
      if (length === 8 + 2 + 3) expect(cut?.packets).toHaveLength(1);
      else expect(cut, String(length)).toBeNull();
    }
    for (const [at, value] of [[0, 0], [1, 2], [8, 255], [9, 0]] as const) {
      const bad = good.slice();
      bad[at] = value;
      expect(unpackMusic(bad), String(at)).toBeNull();
    }
    expect(unpackMusic(packMusic({ stream: 0, first: 0, packets: Array.from({ length: 17 }, () => bytes(1)) }))).toBeNull();
    for (const other of [null, 'music', {}, 4]) expect(unpackMusic(other)).toBeNull();
  });
});

describe('when each piece of music plays', () => {
  const RATE = 1000;
  const piece = { frames: 100 };
  const lead = MUSIC_LEAD.first * RATE;

  it('gathers some first, then lays every piece where the last one ends', () => {
    const schedule = new MusicSchedule(RATE);
    const count = lead / piece.frames;
    for (let i = 1; i < count; i += 1) expect(schedule.put(piece, 0)).toEqual([]);
    const first = schedule.put(piece, 0);
    expect(first.map(({ at }) => at)).toEqual(Array.from({ length: count }, (_, i) => 50 + i * 100));
    expect(schedule.put(piece, 60)).toEqual([{ piece, at: lead + 50 }]);
    expect(schedule.end).toBe(lead + 150);
  });

  it('gathers more after the line ran dry', () => {
    const schedule = new MusicSchedule(RATE);
    for (let i = 0; i < lead / piece.frames; i += 1) schedule.put(piece, 0);
    let held = 0;
    while (schedule.put(piece, 2000).length === 0) held += 1;
    expect((held + 1) * piece.frames).toBeGreaterThanOrEqual(lead * MUSIC_LEAD.growth);
    expect(schedule.end).toBeGreaterThan(2000 + lead);
    // However often it does, the wait has an end.
    for (let round = 1; round < 12; round += 1) while (schedule.put(piece, round * 100_000).length === 0) { /* gathers */ }
    held = 0;
    while (schedule.put(piece, 5_000_000).length === 0) held += 1;
    expect((held + 1) * piece.frames).toBe(MUSIC_LEAD.most * RATE);
    // What the line taught holds for the next music on the page.
    expect(schedule.needs).toBe(MUSIC_LEAD.most);
    expect(new MusicSchedule(RATE, schedule.needs).needs).toBe(MUSIC_LEAD.most);
  });

  it('lets go what came in a heap after a stall, so it stays near', () => {
    const schedule = new MusicSchedule(RATE);
    for (let i = 0; i < 200; i += 1) schedule.put(piece, 0);
    expect(schedule.end).toBeLessThanOrEqual((MUSIC_LEAD.first + MUSIC_LEAD.over) * RATE + piece.frames);
    expect(schedule.put(piece, 1000)).toHaveLength(1);
  });

  it('plays the little it has when the music ends', () => {
    const schedule = new MusicSchedule(RATE);
    schedule.put(piece, 0);
    expect(schedule.rest(500)).toEqual([{ piece, at: 550 }]);
    expect(schedule.rest(500)).toEqual([]);
  });
});

describe('the kept volume', () => {
  const memory = (kept?: string) => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? kept ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    return () => storage;
  };

  it('comes back, and nonsense does not', () => {
    const storage = memory();
    expect(loadMusicVolume(storage)).toBe(DEFAULT_MUSIC_VOLUME);
    for (const volume of [0, 35, 100]) {
      saveMusicVolume(volume, storage);
      expect(loadMusicVolume(storage)).toBe(volume);
    }
    for (const kept of ['', '-5', '101', '3.5', 'loud']) expect(loadMusicVolume(memory(kept)), kept).toBe(DEFAULT_MUSIC_VOLUME);
    const none = (): never => { throw new Error('private window'); };
    expect(loadMusicVolume(none)).toBe(DEFAULT_MUSIC_VOLUME);
    expect(() => saveMusicVolume(5, none)).not.toThrow();
  });
});

/** A GM whose Atlas can play, and players who may listen. */
function table() {
  const network = new MemoryNetwork();
  const gm = new GmSession(network.host('gm'), { title: 'Table', onJoinRequest: (player: SessionPlayer) => { gm.allow(player.playerId); }, onRequestClosed: () => undefined, onPlayersChanged: (now) => sender.playersChanged(now) });
  let output: AudioNode | null = null;
  let on = true;
  const hears = new Set<() => void>();
  const subscribe = (hear: () => void): (() => void) => { hears.add(hear); return () => hears.delete(hear); };
  const tell = (): void => { for (const hear of [...hears]) hear(); };
  const captures: Array<{ output: AudioNode; sink: MusicSink; stopped: boolean }> = [];
  const sender: MusicSender = new MusicSender({
    session: gm, sound: { output: () => output, subscribe }, wanted: { on: () => on, subscribe },
    capture: (from, sink) => {
      const capture = { output: from, sink, stopped: false };
      captures.push(capture);
      return { stop: () => { capture.stopped = true; } };
    },
  });
  gm.start();
  sender.start();
  const join = async (name: string) => {
    const played: boolean[] = [];
    const chunks: Array<ReturnType<typeof unpackMusic>> = [];
    const session = new PlayerSession({
      hostId: 'gm', name, playerKey: `key-of-${name}`, clientVersion: '1', transport: network.client(), onChange: () => undefined,
      onMusic: (playing) => { played.push(playing); }, onMusicData: (data) => { chunks.push(unpackMusic(data)); },
    });
    session.start();
    await vi.advanceTimersByTimeAsync(0);
    return { session, played, chunks, id: () => gm.getPlayers().find((player) => player.name === name)!.playerId };
  };
  return {
    gm, sender, captures, join,
    sounds: (node: AudioNode | null) => { output = node; tell(); },
    turn: (now: boolean) => { on = now; tell(); },
    links: () => [...(gm as unknown as { links: Map<MemoryLink, unknown> }).links.keys()],
  };
}
const NODE = {} as AudioNode;
const OTHER = {} as AudioNode;
const packets = (sink: MusicSink, count: number, from = 0): void => { for (let i = 0; i < count; i += 1) sink.packet(bytes(from + i)); };

describe("the GM's music to the players", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('is listened to only while it plays and a player wants it', async () => {
    const w = table();
    const ada = await w.join('Ada');
    ada.session.sendMusicReady(true);
    expect(w.captures).toHaveLength(0);
    w.sounds(NODE);
    expect(ada.played).toEqual([true]);
    expect(w.captures).toHaveLength(1);
    expect(w.sender.hears(ada.id())).toBe(true);
    ada.session.sendMusicReady(false);
    expect(w.captures[0]!.stopped).toBe(true);
    expect(w.sender.hears(ada.id())).toBe(false);
    ada.session.sendMusicReady(true);
    w.sounds(OTHER);
    expect(w.captures.map(({ output, stopped }) => [output === OTHER, stopped])).toEqual([[false, true], [false, true], [true, false]]);
    w.sounds(null);
    expect(w.captures[2]!.stopped).toBe(true);
    expect(ada.played).toEqual([true, false]);
  });

  it('goes two packets at a time to those who asked, and to nobody else', async () => {
    const w = table();
    const [ada, bob] = [await w.join('Ada'), await w.join('Bob')];
    ada.session.sendMusicReady(true);
    w.sounds(NODE);
    const { sink } = w.captures[0]!;
    packets(sink, 3);
    expect(ada.chunks).toEqual([{ stream: 0, first: 0, packets: [bytes(0), bytes(1)] }]);
    // Silence sends what waits, and the next packet starts another stream.
    sink.pause();
    packets(sink, 2, 10);
    expect(ada.chunks.slice(1)).toEqual([{ stream: 0, first: 2, packets: [bytes(2)] }, { stream: 1, first: 0, packets: [bytes(10), bytes(11)] }]);
    expect(bob.chunks).toEqual([]);
    expect(bob.played).toEqual([true]);
  });

  it('is kept by the GM who wants it to themself', async () => {
    const w = table();
    const ada = await w.join('Ada');
    ada.session.sendMusicReady(true);
    w.turn(false);
    w.sounds(NODE);
    expect([ada.played, w.captures]).toEqual([[], []]);
    w.turn(true);
    expect([ada.played, w.captures.length]).toEqual([[true], 1]);
    packets(w.captures[0]!.sink, 3);
    w.turn(false);
    expect([ada.played, w.captures[0]!.stopped]).toEqual([[true, false], true]);
    // The packet that waited for another is not sent after the end.
    expect(ada.chunks.map((chunk) => chunk?.packets.length)).toEqual([2]);
    w.turn(true);
    packets(w.captures[1]!.sink, 2);
    expect(ada.chunks.at(-1)).toMatchObject({ stream: 1, first: 0 });
  });

  it('is told to who comes later, and asked for again by who comes back', async () => {
    const w = table();
    w.sounds(NODE);
    const ada = await w.join('Ada');
    expect(ada.played).toEqual([true]);
    ada.session.sendMusicReady(true);
    expect(w.sender.hears(ada.id())).toBe(true);
    w.links()[0]!.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.captures[0]!.stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(w.sender.hears(ada.id())).toBe(true);
    expect(w.captures.at(-1)!.stopped).toBe(false);
  });

  it('stops with the last listener the GM removes, and with the session', async () => {
    const w = table();
    w.sounds(NODE);
    const ada = await w.join('Ada');
    ada.session.sendMusicReady(true);
    w.gm.kick(ada.id());
    expect(w.captures[0]!.stopped).toBe(true);
    const bob = await w.join('Bob');
    bob.session.sendMusicReady(true);
    w.sender.stop();
    expect(w.captures[1]!.stopped).toBe(true);
    w.sounds(OTHER);
    expect(w.captures).toHaveLength(2);
  });

  it('waits for nobody: a player whose line is behind misses it, and hears the rest of the game', async () => {
    const w = table();
    w.sounds(NODE);
    const ada = await w.join('Ada');
    ada.session.sendMusicReady(true);
    const [link] = w.links();
    const waits = vi.spyOn(link!, 'bufferedAmount').mockReturnValue(SESSION_LIMITS.maxWaitingBytes + 1);
    packets(w.captures[0]!.sink, 2);
    expect(ada.chunks).toEqual([]);
    waits.mockReturnValue(SESSION_LIMITS.maxWaitingBytes);
    packets(w.captures[0]!.sink, 2);
    expect(ada.chunks.map((chunk) => chunk?.first)).toEqual([2]);
  });

  it('that a page never asked for counts as nonsense, as before', async () => {
    const w = table();
    const ada = await w.join('Ada');
    w.gm.sendBytes(ada.id(), new ArrayBuffer(20));
    expect(ada.chunks).toEqual([]);
    w.gm.sendBytes('nobody', new ArrayBuffer(20));
  });
});
