import type { DoorSocket } from '../../src/app/online/transport/doorLink';

type Bytes = Uint8Array<ArrayBuffer>;

/** Two ends of a web socket in memory; whoever passes it on sees `passed` and may change what goes `to` an end. */
export function socketPair(): { player: DoorSocket; gm: DoorSocket; passed: Bytes[]; to: { player(bytes: Bytes): void; gm(bytes: Bytes): void }; full: { player: number; gm: number } } {
  const passed: Bytes[] = [];
  const full = { player: 0, gm: 0 };
  const hear: Record<'player' | 'gm', (bytes: Bytes) => void> = { player: () => undefined, gm: () => undefined };
  const gone: Record<'player' | 'gm', () => void> = { player: () => undefined, gm: () => undefined };
  let open = true;
  const close = (): void => {
    if (!open) return;
    open = false;
    queueMicrotask(() => { gone.player(); gone.gm(); });
  };
  const end = (me: 'player' | 'gm', other: 'player' | 'gm'): DoorSocket => ({
    send: (bytes) => {
      if (!open) return;
      passed.push(bytes);
      queueMicrotask(() => hear[other](bytes));
    },
    buffered: () => full[me],
    onMessage: (cb) => { hear[me] = cb; },
    onClose: (cb) => { gone[me] = cb; },
    close,
  });
  return { player: end('player', 'gm'), gm: end('gm', 'player'), passed, to: { player: (bytes) => hear.player(bytes), gm: (bytes) => hear.gm(bytes) }, full };
}
