/**
 * The devices this computer has just heard from in its own network, from the system's own list (Linux keeps it as a
 * file). Other systems have no such file: there the list is empty and a player's device is only found by its name.
 */
import { Platform } from 'obsidian';

const PRIVATE = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
const KNOWN = 0x2;

/** The addresses of `/proc/net/arp` that answered: "192.168.50.44  0x1  0x2  aa:bb:cc:dd:ee:ff  *  wlan0". */
export function neighboursIn(table: string): string[] {
  return table.split('\n').slice(1).map((line) => line.trim().split(/\s+/))
    .filter(([address = '', , flags = '']) => PRIVATE.test(address) && (Number(flags) & KNOWN) !== 0)
    .map(([address]) => address!);
}

export function lanNeighbours(): string[] {
  if (!Platform.isDesktopApp || !Platform.isLinux) return [];
  try {
    const load = (window as { require?: (name: string) => unknown }).require;
    const fs = load?.('fs') as { readFileSync(path: string, encoding: 'utf8'): string } | undefined;
    return fs ? neighboursIn(fs.readFileSync('/proc/net/arp', 'utf8')) : [];
  } catch {
    return [];
  }
}
