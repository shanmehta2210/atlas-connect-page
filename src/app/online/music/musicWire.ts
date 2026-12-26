/**
 * Atlas's music on its way to the players' pages: a few Opus packets at a time, in one binary message on the control
 * channel (every other message there is text). Shared with the web page, which trusts nothing it is sent.
 *
 * `m`, a version, the stream (2 bytes; a new one starts after a silence or a restart), the number of the first packet in it
 * (4 bytes), then each packet with its length (2 bytes) before it.
 */
export const MUSIC_RATE = 48_000;
export const MUSIC_CHANNELS = 2;
/** How long one packet sounds. */
export const MUSIC_PACKET_MS = 60;
/** Packets in one message. */
export const MUSIC_PACKETS = 2;

export interface MusicChunk {
  stream: number;
  /** The number of the first packet in its stream. */
  first: number;
  packets: readonly Uint8Array[];
}

const MARK = 0x6d;
const VERSION = 1;
const HEAD = 8;
/** No Opus packet is longer. */
const MAX_PACKET = 8_192;
const MAX_PACKETS = 16;

export function packMusic({ stream, first, packets }: MusicChunk): ArrayBuffer {
  const bytes = new Uint8Array(HEAD + packets.reduce((sum, packet) => sum + 2 + packet.length, 0));
  const view = new DataView(bytes.buffer);
  view.setUint8(0, MARK);
  view.setUint8(1, VERSION);
  view.setUint16(2, stream);
  view.setUint32(4, first);
  let at = HEAD;
  for (const packet of packets) {
    view.setUint16(at, packet.length);
    bytes.set(packet, at + 2);
    at += 2 + packet.length;
  }
  return bytes.buffer;
}

/** The music in a message; null for anything that is none, whole. */
export function unpackMusic(data: unknown): MusicChunk | null {
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
  if (!bytes || bytes.length <= HEAD || bytes[0] !== MARK || bytes[1] !== VERSION) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const packets: Uint8Array[] = [];
  let at = HEAD;
  while (at < bytes.length) {
    if (at + 2 > bytes.length || packets.length >= MAX_PACKETS) return null;
    const length = view.getUint16(at);
    if (length === 0 || length > MAX_PACKET || at + 2 + length > bytes.length) return null;
    packets.push(bytes.slice(at + 2, at + 2 + length));
    at += 2 + length;
  }
  return { stream: view.getUint16(2), first: view.getUint32(4), packets };
}
