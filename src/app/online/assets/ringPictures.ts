/**
 * The pictures of Atlas's rings as files to send. Atlas gives each as an address a page can draw: its own as data in the address, one of the
 * vault's as the file's. Neither is a vault path, so each goes by a name made up here; its fingerprint is all players ever see.
 */
import type { ImageFiles } from '../scene/sceneContracts';

const NAME = 'atlas-ring:';
/** Addresses by the name they go by. A ring whose picture changes gets another address, and with it another name. */
const addresses = new Map<string, string>();
const names = new Map<string, string>();
/** More rings than anyone has; past it the oldest names are forgotten, and asked for again by the next projection. */
const KEPT = 512;

const ENDINGS: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/avif': 'avif', 'image/gif': 'gif' };

/** The ending that says what kind of picture is behind `address`; null for what is no picture sent to players. */
function endingOf(address: string): string | null {
  const data = /^data:([a-z]+\/[a-z0-9.+-]+)[;,]/i.exec(address);
  if (data) return ENDINGS[data[1]!.toLowerCase()] ?? null;
  const file = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(address);
  const ending = file?.[1]?.toLowerCase();
  return ending === undefined ? null : ending === 'jpeg' ? 'jpg' : Object.values(ENDINGS).includes(ending) ? ending : null;
}

/** The name the picture at `address` goes by among the images to send; null for none. */
export function ringPicture(address: unknown): string | null {
  if (typeof address !== 'string' || address === '') return null;
  const known = names.get(address);
  if (known !== undefined) return known;
  const ending = endingOf(address);
  if (ending === null) return null;
  const name = `${NAME}${nextNumber++}.${ending}`;
  names.set(address, name);
  addresses.set(name, address);
  if (addresses.size > KEPT) {
    const [oldest, at] = addresses.entries().next().value!;
    addresses.delete(oldest);
    names.delete(at);
  }
  return name;
}
let nextNumber = 1;

/** Reads what an address holds. Data in the address is decoded here: a page's rules may forbid fetching it. */
async function readAddress(address: string): Promise<ArrayBuffer> {
  const data = /^data:[^,]*;base64,/i.exec(address);
  if (data) return Uint8Array.from(atob(address.slice(data[0].length)), (letter) => letter.charCodeAt(0)).buffer;
  // The vault's own file, by the address Obsidian shows it at (`app://…`): `requestUrl` reads the web only.
  const answer = await window.fetch(address);
  if (!answer.ok) throw new Error('The ring\'s picture could not be read');
  return answer.arrayBuffer();
}

/** `files`, and the pictures `ringPicture` named beside them. */
export function withRingPictures(files: ImageFiles): ImageFiles {
  return {
    ...files,
    stat: (path) => {
      const address = path.startsWith(NAME) ? addresses.get(path) : undefined;
      return path.startsWith(NAME) ? (address === undefined ? null : { size: address.length, mtime: 0 }) : files.stat(path);
    },
    read: async (path, raw) => {
      if (!path.startsWith(NAME)) return files.read(path, raw);
      const address = addresses.get(path);
      if (address === undefined) throw new Error('This ring is no longer known');
      return readAddress(address);
    },
  };
}
