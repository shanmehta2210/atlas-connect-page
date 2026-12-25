/**
 * The way from the internet to this computer for the second way in: Cloudflare's own program `cloudflared`, which the GM
 * installs, asks Cloudflare for an address of its own for as long as it runs (a "quick tunnel": no account, no router
 * settings). It only calls out, so no port of this computer is opened to anyone.
 */
import { isDoorHost } from '../../app/online/transport/doorClient';
import type { NodeChild, NodeParts } from './nodeParts';

export const TUNNEL_PROGRAM = 'cloudflared';
/** How long Cloudflare may take to give an address. */
export const TUNNEL_OPEN_MS = 15_000;
/** An address is given before the tunnel to it stands; one whose program says nothing more is taken as it is. */
const STANDS_AFTER_MS = 6_000;
/** `cloudflared` waits this long for players when it is told to stop. */
const GRACE = '1s';
/** What of its output is looked through at most. */
const KEPT_OUTPUT = 20_000;

const USUAL_PLACES: Readonly<Record<string, readonly string[]>> = {
  linux: ['/usr/bin', '/usr/local/bin', '/opt/bin'],
  darwin: ['/opt/homebrew/bin', '/usr/local/bin'],
  win32: ['C:\\Program Files (x86)\\cloudflared', 'C:\\Program Files\\cloudflared'],
};

/** Where `cloudflared` is on this computer; null where it is not installed. */
export function findTunnelProgram({ fs, path, process }: Pick<NodeParts, 'fs' | 'path' | 'process'>): string | null {
  const windows = process.platform === 'win32';
  const folders = [...(process.env.PATH ?? process.env.Path ?? '').split(path.delimiter), ...(USUAL_PLACES[process.platform] ?? [])];
  for (const folder of folders) {
    // A folder named relative to wherever Obsidian was started is nobody's program folder.
    if (!folder || !(windows ? /^[A-Za-z]:[\\/]/.test(folder) : folder.startsWith('/'))) continue;
    const file = path.join(folder, windows ? `${TUNNEL_PROGRAM}.exe` : TUNNEL_PROGRAM);
    try {
      // 1: may be run.
      fs.accessSync(file, 1);
      return file;
    } catch { /* not here */ }
  }
  return null;
}

export interface Tunnel {
  readonly host: string;
  onEnded(cb: () => void): void;
  close(): void;
}

/** The address in what `cloudflared` has said so far; null before it is there. */
export function addressIn(output: string): string | null {
  for (const [, host = ''] of output.matchAll(/https:\/\/([a-z0-9.-]+)/g)) if (isDoorHost(host)) return host;
  return null;
}

/** Its last complaint, for the GM: "2026-12-25T05:00:00Z ERR failed to request quick Tunnel: …". */
export function complaintIn(output: string): string | null {
  const lines = output.split('\n').filter((line) => /\b(?:ERR|FTL)\b|failed to/i.test(line));
  const last = lines.at(-1)?.replace(/^\S+Z\s+/, '').replace(/^(?:ERR|FTL)\s+/, '').trim();
  return last ? last.slice(0, 160) : null;
}

export function openTunnel({ childProcess }: Pick<NodeParts, 'childProcess'>, program: string, port: number): Promise<Tunnel> {
  return new Promise((resolve, reject) => {
    let output = '';
    let child: NodeChild;
    let ended = false;
    let settled = false;
    let stands: number | null = null;
    const listeners = new Set<() => void>();
    const stop = (): void => {
      window.removeEventListener('beforeunload', stop);
      if (!ended) child.kill();
    };
    const finish = (): void => {
      settled = true;
      window.clearTimeout(timer);
      if (stands !== null) window.clearTimeout(stands);
    };
    const fail = (message: string): void => {
      if (settled) return;
      finish();
      stop();
      reject(new Error(message));
    };
    const timer = window.setTimeout(() => fail(complaintIn(output) ?? 'Cloudflare gave no address in time.'), TUNNEL_OPEN_MS);
    try {
      child = childProcess.spawn(program, ['tunnel', '--no-autoupdate', '--grace-period', GRACE, '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    } catch (error) {
      window.clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const take = (host: string): void => {
      if (settled) return;
      finish();
      resolve({ host, onEnded: (cb) => { if (ended) cb(); else listeners.add(cb); }, close: () => { listeners.clear(); stop(); } });
    };
    child.stderr?.on('data', (bytes) => {
      if (settled) return;
      output = (output + bytes.toString()).slice(-KEPT_OUTPUT);
      const host = addressIn(output);
      if (!host) return;
      if (/Registered tunnel connection/i.test(output)) take(host);
      else stands ??= window.setTimeout(() => take(host), STANDS_AFTER_MS);
    });
    child.on('error', (error) => { ended = true; fail(error.message); });
    child.on('exit', () => {
      ended = true;
      window.removeEventListener('beforeunload', stop);
      fail(complaintIn(output) ?? 'cloudflared stopped at once.');
      for (const cb of [...listeners]) cb();
    });
    // Obsidian closing does not unload its plugins: the tunnel must not outlive it.
    window.addEventListener('beforeunload', stop);
  });
}
