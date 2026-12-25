import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { TransportFailure } from '../../../../src/app/online/transport/peerOptions';
import { PLAYER_BLOCKED, type ClientTransport, type HostTransport, type PeerLink, type TransportError } from '../../../../src/app/online/transport/types';
import { BLOCKED_TOLD_MS, clientByBothWays, DOOR_CLOSED, HEAD_START_MS, hostByBothWays, type OpenDoor } from '../../../../src/app/online/transport/waysIn';

const address = { host: 'some-four-plain-words.trycloudflare.com', secret: 'x'.repeat(43) };
const link = (remoteId: string): PeerLink => ({ remoteId, close: vi.fn() }) as unknown as PeerLink;

/** A way whose attempts the test settles by hand. */
function way(): { attempts: Array<{ resolve(link: PeerLink): void; reject(error: unknown): void; signal?: AbortSignal | undefined }>; connect: Mock<(to: unknown, signal?: AbortSignal) => Promise<PeerLink>> } {
  const attempts: ReturnType<typeof way>['attempts'] = [];
  const open = (signal?: AbortSignal): Promise<PeerLink> => new Promise((resolve, reject) => { attempts.push({ resolve, reject, signal }); });
  return { attempts, connect: vi.fn((_: unknown, signal?: AbortSignal) => open(signal)) };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('a player with both ways in', () => {
  it('is the direct way alone where the link names no second one', () => {
    const direct: ClientTransport = { connect: vi.fn() };
    expect(clientByBothWays(direct, null)).toBe(direct);
  });

  it('takes the direct way when it works, and never asks for the other', async () => {
    const [direct, door] = [way(), way()];
    const joining = clientByBothWays(direct, address, door.connect).connect('gm');
    const got = link('direct');
    direct.attempts[0]!.resolve(got);
    expect(await joining).toBe(got);
    await vi.advanceTimersByTimeAsync(HEAD_START_MS * 2);
    expect(door.connect).not.toHaveBeenCalled();
  });

  it('tries the second beside it once the first takes long, calls the loser off, and starts with the winner next time', async () => {
    const [direct, door] = [way(), way()];
    const transport = clientByBothWays(direct, address, door.connect);
    const joining = transport.connect('gm');
    await vi.advanceTimersByTimeAsync(HEAD_START_MS - 1);
    expect(door.connect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const got = link('door');
    door.attempts[0]!.resolve(got);
    expect(await joining).toBe(got);
    expect(direct.attempts[0]!.signal?.aborted).toBe(true);
    expect(door.attempts[0]!.signal?.aborted).toBe(false);
    // One that opens all the same is not left open.
    const late = link('late');
    direct.attempts[0]!.resolve(late);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.close).toHaveBeenCalledOnce();

    void transport.connect('gm').catch(() => undefined);
    expect(door.attempts).toHaveLength(2);
    expect(direct.attempts).toHaveLength(1);
  });

  it('tries the second at once when the first fails, and says what the direct way said when neither works', async () => {
    const [direct, door] = [way(), way()];
    const joining = clientByBothWays(direct, address, door.connect).connect('gm');
    const said = expect(joining).rejects.toMatchObject({ code: 'peer-unavailable' });
    direct.attempts[0]!.reject(new TransportFailure('peer-unavailable', 'nobody'));
    await vi.advanceTimersByTimeAsync(0);
    expect(door.attempts).toHaveLength(1);
    door.attempts[0]!.reject(new TransportFailure('door', 'shut'));
    await said;
  });

  it('can be called off', async () => {
    const [direct, door] = [way(), way()];
    const off = new AbortController();
    const said = expect(clientByBothWays(direct, address, door.connect).connect('gm', off.signal)).rejects.toMatchObject({ code: 'aborted' });
    off.abort();
    await said;
    expect(direct.attempts[0]!.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(HEAD_START_MS);
    expect(door.connect).not.toHaveBeenCalled();
  });
});

function fakeHost(): HostTransport & { arrive(link: PeerLink): void; fail(code: string): void; closed: ReturnType<typeof vi.fn> } {
  const links = new Set<(link: PeerLink) => void>();
  const errors = new Set<(error: TransportError) => void>();
  const closed = vi.fn();
  return {
    id: 'gm', closed, close: closed,
    onConnection: (cb) => { links.add(cb); return () => links.delete(cb); },
    onError: (cb) => { errors.add(cb); return () => errors.delete(cb); },
    arrive: (one) => { for (const cb of links) cb(one); },
    fail: (code) => { for (const cb of errors) cb(new TransportFailure(code, code)); },
  };
}
function fakeDoor(): OpenDoor & { arrive(link: PeerLink): void; end(): void; closed: ReturnType<typeof vi.fn> } {
  const links = new Set<(link: PeerLink) => void>();
  const ends = new Set<() => void>();
  const closed = vi.fn();
  return {
    address, closed, close: closed,
    onLink: (cb) => { links.add(cb); return () => links.delete(cb); },
    onClosed: (cb) => { ends.add(cb); return () => ends.delete(cb); },
    arrive: (one) => { for (const cb of links) cb(one); },
    end: () => { for (const cb of ends) cb(); },
  };
}

describe('a session with both ways in', () => {
  it('is the direct host as it was without a second way, or where that did not open', async () => {
    const host = fakeHost();
    expect(await hostByBothWays(Promise.resolve(host), Promise.resolve(null))).toBe(host);
    expect(await hostByBothWays(Promise.resolve(host), Promise.reject(new Error('no')))).toBe(host);
  });

  it('hears players from both, and closes both', async () => {
    const [host, door] = [fakeHost(), fakeDoor()];
    const both = await hostByBothWays(Promise.resolve(host), Promise.resolve(door));
    expect(both).toMatchObject({ id: 'gm', door: address });
    const got: string[] = [];
    const stop = both.onConnection(({ remoteId }) => got.push(remoteId));
    host.arrive(link('a'));
    door.arrive(link('b'));
    stop();
    host.arrive(link('c'));
    door.arrive(link('d'));
    expect(got).toEqual(['a', 'b']);
    both.close();
    expect(host.closed).toHaveBeenCalledOnce();
    expect(door.closed).toHaveBeenCalledOnce();
  });

  it('does not tell of a player the direct way kept out who came in by the second', async () => {
    const [host, door] = [fakeHost(), fakeDoor()];
    const both = await hostByBothWays(Promise.resolve(host), Promise.resolve(door));
    const told: string[] = [];
    both.onError(({ code }) => told.push(code));
    host.fail(PLAYER_BLOCKED);
    door.arrive(link('b'));
    host.fail(PLAYER_BLOCKED);
    host.fail('network');
    expect(told).toEqual([PLAYER_BLOCKED, 'network']);
    await vi.advanceTimersByTimeAsync(BLOCKED_TOLD_MS + 1);
    host.fail(PLAYER_BLOCKED);
    door.end();
    expect(told).toEqual([PLAYER_BLOCKED, 'network', PLAYER_BLOCKED, DOOR_CLOSED]);
  });

  it('starts by the second way alone when the server for joining is down, and says so', async () => {
    const door = fakeDoor();
    const both = await hostByBothWays(Promise.reject(new TransportFailure('network', 'down')), Promise.resolve(door));
    expect(both.id).toMatch(/^[A-Za-z0-9_-]+$/);
    const told: string[] = [];
    both.onError(({ message }) => told.push(message));
    await vi.advanceTimersByTimeAsync(1);
    expect(told).toEqual([expect.stringContaining('second way')]);
    await expect(hostByBothWays(Promise.reject(new TransportFailure('network', 'down')), Promise.resolve(null))).rejects.toMatchObject({ message: 'down' });
  });
});
