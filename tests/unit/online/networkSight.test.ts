import { afterEach, describe, expect, it, vi } from 'vitest';
import { networkSight, SIGHT_MS, sightOf, sightText } from '../../../src/app/online/page/networkSight';

const outside = (address: string, port: number, relatedPort = 0): RTCIceCandidate => ({ type: 'srflx', address, port, relatedPort, candidate: `candidate:1 1 udp 1 ${address} ${port} typ srflx raddr 0.0.0.0 rport ${relatedPort}` }) as RTCIceCandidate;
const inside = (address: string): RTCIceCandidate => ({ type: 'host', address, port: 5000, relatedPort: null, candidate: `candidate:1 1 udp 1 ${address} 5000 typ host` }) as RTCIceCandidate;

afterEach(() => { vi.useRealTimers(); });

describe('what a player\'s network does', () => {
  it('is told from the outside addresses the browser was given', () => {
    expect(sightOf([])).toBe('closed');
    expect(sightOf([inside('b1e0-4f.local'), inside('192.0.2.7')])).toBe('closed');
    expect(sightOf([inside('2001:db8::7')])).toBe('open');
    expect(sightOf([outside('198.51.100.7', 40_001)])).toBe('open');
    // Two answers for one connection.
    expect(sightOf([outside('198.51.100.7', 40_001), outside('198.51.100.7', 40_002)])).toBe('changing');
    // Two connections: over IPv4 and IPv6, or of two inside ports.
    expect(sightOf([outside('198.51.100.7', 40_001), outside('2001:db8::7', 40_002)])).toBe('open');
    expect(sightOf([outside('198.51.100.7', 40_001, 5000), outside('198.51.100.7', 40_002, 5001)])).toBe('open');
  });

  it('is looked at once, in time, and closed again', async () => {
    vi.useFakeTimers();
    const make = (): { connection: RTCPeerConnection; close: ReturnType<typeof vi.fn> } => {
      const close = vi.fn();
      return { close, connection: { close, createDataChannel: vi.fn(), createOffer: () => Promise.resolve({}), setLocalDescription: () => Promise.resolve(), onicecandidate: null } as unknown as RTCPeerConnection };
    };
    const one = make();
    const looking = networkSight((configuration) => { expect(configuration.iceServers).toHaveLength(2); return one.connection; });
    one.connection.onicecandidate!({ candidate: outside('198.51.100.7', 1) } as RTCPeerConnectionIceEvent);
    one.connection.onicecandidate!({ candidate: null } as RTCPeerConnectionIceEvent);
    expect(await looking).toBe('open');
    expect(one.close).toHaveBeenCalledOnce();
    const two = make();
    const silent = networkSight(() => two.connection);
    await vi.advanceTimersByTimeAsync(SIGHT_MS);
    expect(await silent).toBe('closed');
    expect(await networkSight(() => { throw new Error('none here'); })).toBeNull();
    expect(sightText(null)).toBe('');
    expect(sightText('closed')).toContain('hotspot');
  });
});
