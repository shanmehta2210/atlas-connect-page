/**
 * The GM's web sockets for the second way in (RFC 6455, only what a browser needs of it): binary messages, whole or in
 * pieces, pings and closing. It listens on this computer only; what brings players to it is the tunnel (`tunnel.ts`).
 * It trusts nothing it hears: who holds the link's secret is told apart above it (`doorHost.ts`).
 */
import { DOOR_PATH } from '../../app/online/transport/doorClient';
import type { DoorSocket } from '../../app/online/transport/doorLink';
import type { NodeParts, NodeRequest, NodeSocket } from './nodeParts';

type Bytes = Uint8Array<ArrayBuffer>;

/** The largest message taken: well over what a session sends at once (256 KB of control, one piece of an image). */
export const MAX_MESSAGE_BYTES = 1024 * 1024;
const MAX_SOCKETS = 128;
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const PIECE = 0x0;
const BINARY = 0x2;
const CLOSE = 0x8;
const PING = 0x9;
const PONG = 0xa;

export interface DoorServer {
  readonly port: number;
  close(): void;
}

function frame(opcode: number, bytes: Bytes): Bytes {
  const { length } = bytes;
  const head = length < 126 ? 2 : length < 65536 ? 4 : 10;
  const out = new Uint8Array(head + length);
  const view = new DataView(out.buffer);
  out[0] = 0x80 | opcode;
  out[1] = length < 126 ? length : length < 65536 ? 126 : 127;
  if (head === 4) view.setUint16(2, length);
  else if (head === 10) view.setUint32(6, length);
  out.set(bytes, head);
  return out;
}

const joined = (parts: readonly Bytes[], length: number): Bytes => {
  const all = new Uint8Array(length);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
};

/** Reads frames from bytes as they come; `ended` for anything a browser would not send. */
export function frameReader(on: { message(bytes: Bytes): void; ping(bytes: Bytes): void; ended(): void }): (bytes: Uint8Array) => void {
  let parts: Bytes[] = [];
  let have = 0;
  let need = 2;
  let pieces: Bytes[] | null = null;
  let size = 0;
  let over = false;
  const end = (): void => { over = true; parts = []; pieces = null; on.ended(); };

  /** One frame off the front of `bytes`; the bytes it took, or null for "wait until there are `need`". */
  const one = (bytes: Bytes): number | null => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const first = view.getUint8(0);
    const second = view.getUint8(1);
    const opcode = first & 0x0f;
    const last = (first & 0x80) !== 0;
    const short = second & 0x7f;
    const head = 2 + (short === 126 ? 2 : short === 127 ? 8 : 0) + 4;
    // No extension was agreed on, and a browser masks everything it sends.
    if ((first & 0x70) !== 0 || (second & 0x80) === 0) { end(); return null; }
    if (bytes.length < head) { need = head; return null; }
    if (short === 127 && view.getUint32(2) !== 0) { end(); return null; }
    const length = short === 126 ? view.getUint16(2) : short === 127 ? view.getUint32(6) : short;
    if (length + size > MAX_MESSAGE_BYTES) { end(); return null; }
    if (bytes.length < head + length) { need = head + length; return null; }
    const mask = bytes.subarray(head - 4, head);
    const content = bytes.slice(head, head + length);
    for (let at = 0; at < length; at++) content[at] = content[at]! ^ mask[at & 3]!;
    if (opcode >= CLOSE) {
      if (!last || length > 125 || opcode === CLOSE || opcode > PONG) { end(); return null; }
      if (opcode === PING) on.ping(content);
      return head + length;
    }
    if (opcode !== (pieces ? PIECE : BINARY)) { end(); return null; }
    pieces ??= [];
    pieces.push(content);
    size += length;
    if (last) {
      const message = pieces.length === 1 ? content : joined(pieces, size);
      pieces = null;
      size = 0;
      on.message(message);
    }
    return head + length;
  };

  return (bytes) => {
    if (over) return;
    parts.push(new Uint8Array(bytes));
    have += bytes.length;
    if (have < need) return;
    let all = parts.length === 1 ? parts[0]! : joined(parts, have);
    need = 2;
    while (!over && all.length >= need) {
      const took = one(all);
      if (took === null) break;
      all = all.subarray(took);
      need = 2;
    }
    parts = over || all.length === 0 ? [] : [all];
    have = over ? 0 : all.length;
  };
}

function doorSocket(socket: NodeSocket, head: Uint8Array): DoorSocket {
  let hear: (bytes: Bytes) => void = () => undefined;
  let gone: () => void = () => undefined;
  let over = false;
  const finish = (): void => {
    if (over) return;
    over = true;
    gone();
  };
  const close = (): void => {
    if (over) return;
    // `end` sends what is still waiting first; a tunnel that never answers it is not waited for.
    socket.end(frame(CLOSE, new Uint8Array([0x03, 0xe8])));
    window.setTimeout(() => socket.destroy(), 2_000);
    finish();
  };
  const read = frameReader({
    message: (bytes) => hear(bytes),
    ping: (bytes) => { if (!over) socket.write(frame(PONG, bytes)); },
    ended: close,
  });
  socket.setTimeout(0);
  socket.setNoDelay(true);
  socket.on('data', read);
  socket.on('error', () => { socket.destroy(); finish(); });
  socket.on('close', finish);
  return {
    send: (bytes) => { if (!over) socket.write(frame(BINARY, bytes)); },
    buffered: () => (over ? 0 : socket.writableLength),
    onRoom: (cb) => socket.on('drain', cb),
    onMessage: (cb) => {
      hear = cb;
      if (head.length > 0) read(head);
    },
    onClose: (cb) => { gone = cb; },
    close,
  };
}

const named = (request: NodeRequest, name: string): string => {
  const value = request.headers[name];
  return typeof value === 'string' ? value : '';
};

/** Listens on a free port of this computer; every web socket opened there goes to `arrived`. */
export function listenForDoors(node: Pick<NodeParts, 'http' | 'crypto'>, arrived: (socket: DoorSocket) => void): Promise<DoorServer> {
  return new Promise((resolve, reject) => {
    const open = new Set<NodeSocket>();
    // Anyone who opens the address in a browser finds nothing there.
    const server = node.http.createServer((_request, response) => { response.writeHead(404); response.end(); });
    server.on('upgrade', (request, socket, head) => {
      const key = named(request, 'sec-websocket-key');
      if (request.url !== DOOR_PATH || named(request, 'upgrade').toLowerCase() !== 'websocket' || named(request, 'sec-websocket-version') !== '13'
        || !/^[A-Za-z0-9+/]{22}==$/.test(key) || open.size >= MAX_SOCKETS) {
        socket.on('error', () => undefined);
        socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        return;
      }
      open.add(socket);
      socket.on('close', () => open.delete(socket));
      const accept = node.crypto.createHash('sha1').update(key + GUID).digest('base64');
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      arrived(doorSocket(socket, head));
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') { reject(new Error('No port')); return; }
      resolve({
        port: address.port,
        close: () => {
          server.close();
          // What was sent last (the GM's goodbye) still leaves.
          window.setTimeout(() => { for (const socket of open) socket.destroy(); }, 1_500);
        },
      });
    });
  });
}
