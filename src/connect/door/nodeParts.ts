/** The few pieces of Node that Obsidian's desktop app offers and the second way in needs. Asked for when used, never at the start. */
export interface NodeBuffer extends Uint8Array<ArrayBuffer> {
  toString(encoding?: string): string;
}
export interface NodeSocket {
  write(bytes: Uint8Array | string): boolean;
  readonly writableLength: number;
  on(event: 'data', cb: (bytes: NodeBuffer) => void): void;
  on(event: 'close' | 'error' | 'drain', cb: () => void): void;
  end(bytes?: Uint8Array | string): void;
  destroy(): void;
  setNoDelay(on: boolean): void;
  setTimeout(ms: number): void;
}
export interface NodeRequest {
  readonly url?: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}
export interface NodeServer {
  on(event: 'upgrade', cb: (request: NodeRequest, socket: NodeSocket, head: NodeBuffer) => void): void;
  on(event: 'error', cb: (error: Error) => void): void;
  listen(port: number, host: string, cb: () => void): void;
  address(): { port: number } | string | null;
  close(): void;
}
export interface NodeChild {
  readonly stderr: { on(event: 'data', cb: (bytes: NodeBuffer) => void): void } | null;
  on(event: 'error', cb: (error: Error) => void): void;
  on(event: 'exit', cb: (code: number | null) => void): void;
  kill(signal?: string): boolean;
}
export interface NodeParts {
  http: { createServer(answer: (request: NodeRequest, response: { writeHead(status: number): void; end(): void }) => void): NodeServer };
  crypto: { createHash(name: 'sha1'): { update(text: string): { digest(encoding: 'base64'): string } } };
  childProcess: { spawn(program: string, args: readonly string[], options: { stdio: readonly string[]; windowsHide: boolean }): NodeChild };
  fs: { accessSync(path: string, mode?: number): void };
  path: { join(...parts: string[]): string; delimiter: string };
  process: { env: Readonly<Record<string, string | undefined>>; platform: string };
}

/** Null outside the desktop app. */
export function nodeParts(): NodeParts | null {
  const { require: load, process } = window as { require?: (name: string) => unknown; process?: NodeParts['process'] };
  if (!load || !process) return null;
  try {
    return {
      http: load('http') as NodeParts['http'], crypto: load('crypto') as NodeParts['crypto'], childProcess: load('child_process') as NodeParts['childProcess'],
      fs: load('fs') as NodeParts['fs'], path: load('path') as NodeParts['path'], process,
    };
  } catch {
    return null;
  }
}
