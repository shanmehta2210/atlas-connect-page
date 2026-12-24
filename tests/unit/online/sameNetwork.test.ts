import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { candidatesOf, reachOut, shareNetwork } from '../../../src/app/online/transport/sameNetwork';
import { neighboursIn } from '../../../src/connect/lanNeighbours';

const line = (address: string, port: number, type: string, more = ''): string => `a=candidate:1 1 udp 2113937151 ${address} ${port} typ ${type}${more}\r\n`;
const PHONE = `v=0\r\n${line('6f0c-aa.local', 41000, 'host', ' generation 0')}${line('203.0.113.7', 41000, 'srflx', ' raddr 0.0.0.0 rport 0')}`;
const PC = `v=0\r\n${line('192.168.50.20', 50000, 'host')}${line('203.0.113.7', 50000, 'srflx')}`;

function connection(local: string, remote: string) {
  const added: string[] = [];
  const pc = {
    iceConnectionState: 'checking', localDescription: { sdp: local }, remoteDescription: { sdp: remote },
    addIceCandidate: (init: RTCIceCandidateInit) => { added.push(init.candidate!); return Promise.resolve(); },
  };
  return { pc: pc as unknown as RTCPeerConnection, added, state: (next: string) => { pc.iceConnectionState = next; } };
}

describe('two devices behind one router', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('reads the ways of a description, and that both sides name the same outside address', () => {
    expect(candidatesOf(PHONE)).toEqual([{ address: '6f0c-aa.local', port: 41000, type: 'host' }, { address: '203.0.113.7', port: 41000, type: 'srflx' }]);
    expect(shareNetwork(connection(PC, PHONE).pc)).toBe(true);
    expect(shareNetwork(connection(PC, PHONE.replace('203.0.113.7', '198.51.100.2')).pc)).toBe(false);
    expect(candidatesOf(undefined)).toEqual([]);
  });

  it('tries each neighbour once at the port the hidden device named, also one that turns up later, until the connection stands', () => {
    const w = connection(PC, PHONE);
    let known = ['192.168.50.1'];
    reachOut(w.pc, () => known);
    expect(w.added).toEqual([expect.stringMatching(/ 192\.168\.50\.1 41000 typ host$/)]);
    known = ['192.168.50.1', '192.168.50.33'];
    vi.advanceTimersByTime(900);
    expect(w.added).toHaveLength(2);
    expect(w.added[1]).toMatch(/ 192\.168\.50\.33 41000 typ host$/);
    w.state('connected');
    known = ['192.168.50.55'];
    vi.advanceTimersByTime(5000);
    expect(w.added).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves the neighbours alone for a player from elsewhere, and stops looking in the end', () => {
    const w = connection(PC, PHONE.replace('203.0.113.7', '198.51.100.2'));
    reachOut(w.pc, () => ['192.168.50.33']);
    vi.advanceTimersByTime(60_000);
    expect(w.added).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reads the system's list: devices of a private network that answered", () => {
    expect(neighboursIn(`IP address       HW type     Flags       HW address            Mask     Device
192.168.50.44      0x1         0x2         aa:bb:cc:dd:ee:01     *        wlan0
192.168.50.33      0x1         0x0         00:00:00:00:00:00     *        wlan0
203.0.113.9      0x1         0x2         aa:bb:cc:dd:ee:02     *        eth0
10.0.0.4         0x1         0x2         aa:bb:cc:dd:ee:03     *        wlan0
`)).toEqual(['192.168.50.44', '10.0.0.4']);
    expect(neighboursIn('')).toEqual([]);
  });
});
