import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkRelay, RELAY_CHECK_MS, relayAnswerText, relaysText } from '../../../src/connect/relayCheck';

const RELAY = { urls: 'turn:relay.example.org:443', username: 'user', credential: 'secret' };

/** Just enough of RTCPeerConnection to be asked for a relayed address. */
class FakeConnection {
  onicecandidate: ((event: { candidate: { type?: string; candidate: string } | null }) => void) | null = null;
  onicecandidateerror: ((event: { errorCode: number }) => void) | null = null;
  closed = false;
  constructor(readonly configuration: RTCConfiguration) {}
  createDataChannel(): void {}
  createOffer(): Promise<object> { return Promise.resolve({}); }
  setLocalDescription(): Promise<void> { return Promise.resolve(); }
  close(): void { this.closed = true; }
}

function ask(): { answer: ReturnType<typeof checkRelay>; connection: FakeConnection } {
  let connection: FakeConnection | null = null;
  const answer = checkRelay(RELAY, (configuration) => (connection = new FakeConnection(configuration)) as unknown as RTCPeerConnection);
  return { answer, connection: connection! };
}

afterEach(() => { vi.useRealTimers(); });

describe('checkRelay', () => {
  it('asks the relay alone for a place, and says how long it took', async () => {
    const { answer, connection } = ask();
    expect(connection.configuration).toEqual({ iceServers: [RELAY], iceTransportPolicy: 'relay' });
    connection.onicecandidate!({ candidate: { candidate: 'candidate:1 1 udp 1 203.0.113.7 5000 typ relay raddr 0.0.0.0' } });
    await expect(answer).resolves.toMatchObject({ works: true });
    expect(connection.closed).toBe(true);
  });

  it('tells a login the relay does not know from one that does not answer', async () => {
    const wrong = ask();
    wrong.connection.onicecandidateerror!({ errorCode: 401 });
    wrong.connection.onicecandidate!({ candidate: null });
    await expect(wrong.answer).resolves.toEqual({ works: false, why: 'login' });
    vi.useFakeTimers();
    const silent = ask();
    silent.connection.onicecandidateerror!({ errorCode: 701 });
    vi.advanceTimersByTime(RELAY_CHECK_MS);
    await expect(silent.answer).resolves.toEqual({ works: false, why: 'silent' });
  });

  it('says so where the address is none', async () => {
    await expect(checkRelay(RELAY, () => { throw new SyntaxError('bad address'); })).resolves.toEqual({ works: false, why: 'address' });
  });

  it('puts it in words without the login', () => {
    const answers = [{ works: true, ms: 120 } as const, { works: false, why: 'login' } as const, { works: false, why: 'silent' } as const];
    expect(answers.map((answer) => relayAnswerText(RELAY, answer))).toEqual([
      'turn:relay.example.org:443 works (120 ms)', 'turn:relay.example.org:443 does not accept this name and password', 'turn:relay.example.org:443 did not answer',
    ]);
    expect(relaysText(answers)).toContain('next session');
    expect(relaysText(answers.slice(1))).toContain('Copy the name and password');
    expect(relaysText(answers.slice(2))).toBe('None of them works from here.');
  });
});
