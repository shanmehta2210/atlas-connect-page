/**
 * The seal on the second way in (`doorLink.ts`). What passes there goes through somebody else's computers, which take
 * the web's own encryption off to pass it on. So both ends seal every message themselves, with a secret only the join
 * link carries: it stands after the link's `#`, which no browser sends anywhere. Whoever passes it on can neither read
 * nor change, repeat or reorder a message; the connection just ends.
 */
export const DOOR_VERSION = 1;
export const NONCE_BYTES = 16;
export const SECRET_BYTES = 32;

export type DoorSide = 'player' | 'gm';
type Bytes = Uint8Array<ArrayBuffer>;

/** Seals what one end sends and opens what it gets, each in the order of its calls. */
export interface Seal {
  seal(bytes: Bytes): Promise<Bytes>;
  /** Rejects for anything the other end did not seal as its next message. */
  open(bytes: Bytes): Promise<Bytes>;
}

export const randomBytes = (count: number): Bytes => crypto.getRandomValues(new Uint8Array(count));

/** Two keys for this one connection, a way each, from the link's secret and what both ends drew for it. */
export async function makeSeal(secret: Bytes, playerNonce: Bytes, gmNonce: Bytes, side: DoorSide): Promise<Seal> {
  const { subtle } = crypto;
  const salt = new Uint8Array([...playerNonce, ...gmNonce]);
  const base = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const key = (way: string, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> => subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode(`atlas-connect door ${DOOR_VERSION} ${way}`) },
    base, { name: 'AES-GCM', length: 256 }, false, [use],
  );
  const [out, back] = side === 'gm' ? ['to player', 'to gm'] as const : ['to gm', 'to player'] as const;
  const [sealing, opening] = await Promise.all([key(out, 'encrypt'), key(back, 'decrypt')]);
  let sent = 0;
  let got = 0;
  return {
    seal: async (bytes) => new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: counted(sent++) }, sealing, bytes)),
    open: async (bytes) => new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: counted(got++) }, opening, bytes)),
  };
}

/** The number of a message as AES-GCM's 12 bytes: never the same twice under one key. */
function counted(count: number): Bytes {
  const bytes = new Uint8Array(12);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, Math.floor(count / 2 ** 32));
  view.setUint32(8, count >>> 0);
  return bytes;
}

export function secretText(secret: Bytes): string {
  return btoa(String.fromCharCode(...secret)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The secret a link carries; null for anything that is none. */
export function secretOf(text: string): Bytes | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(text)) return null;
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0));
}
