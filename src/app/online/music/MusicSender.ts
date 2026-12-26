/**
 * Atlas's music and ambience to the players: what the GM's Atlas plays, as it mixes it, heard at Atlas's own way out
 * (`src/connect/atlasSound.ts`) and sent as one small stream. Only a page that asks gets it (`music-ready`), so a player
 * who turned it off costs nothing; it is listened to only while someone does.
 */
import type { SessionHandler, SessionPlayer } from '../gmSessionTypes';
import type { GmSession } from '../GmSession';
import type { ControlMessage } from '../protocol';
import { captureMusic, type CaptureMusic, type MusicCapture } from './captureMusic';
import { MUSIC_PACKETS, packMusic } from './musicWire';

/** Where Atlas's music passes. */
export interface TableSound {
  /** The node everything Atlas's music page plays goes through; null while it plays nothing. */
  output(): AudioNode | null;
  subscribe(listener: () => void): () => void;
}

/** Whether players hear it. */
export interface MusicSwitch {
  on(): boolean;
  subscribe(listener: () => void): () => void;
}

/** The switch as the GM holds it. */
export interface MusicChoice extends MusicSwitch { set(on: boolean): void }

export interface MusicSenderOptions {
  session: Pick<GmSession, 'use' | 'getPlayers' | 'send' | 'sendBytes'>;
  sound: TableSound;
  wanted: MusicSwitch;
  capture?: CaptureMusic;
}

export class MusicSender implements SessionHandler {
  private readonly listeners = new Set<string>();
  private stops: Array<() => void> = [];
  private playing = false;
  private capture: { output: AudioNode; running: MusicCapture } | null = null;
  private stream = 0;
  private sent = 0;
  private waiting: Uint8Array[] = [];

  constructor(private readonly options: MusicSenderOptions) {}

  start(): void {
    if (this.stops.length > 0) return;
    const { session, sound, wanted } = this.options;
    const update = (): void => this.update();
    this.stops = [session.use(this), sound.subscribe(update), wanted.subscribe(update)];
    this.update();
  }

  stop(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
    this.listeners.clear();
    this.endCapture();
    this.playing = false;
  }

  /** Whether a player's page plays it. */
  hears(playerId: string): boolean { return this.playing && this.listeners.has(playerId); }

  onAdmitted(player: SessionPlayer): void {
    if (this.playing && !player.watcher) this.options.session.send(player.playerId, { v: 1, type: 'music', playing: true });
  }

  onGone(player: SessionPlayer): void {
    if (this.listeners.delete(player.playerId)) this.update();
  }

  playersChanged(players: readonly SessionPlayer[]): void {
    const here = new Set(players.filter(({ status }) => status === 'admitted').map(({ playerId }) => playerId));
    let changed = false;
    for (const id of this.listeners) if (!here.has(id)) changed = this.listeners.delete(id) || changed;
    if (changed) this.update();
  }

  onMessage(player: SessionPlayer, message: ControlMessage): void {
    if (message.type !== 'music-ready' || player.watcher) return;
    if (message.on) this.listeners.add(player.playerId);
    else this.listeners.delete(player.playerId);
    this.update();
  }

  private update(): void {
    if (this.stops.length === 0) return;
    const output = this.options.wanted.on() ? this.options.sound.output() : null;
    if ((output !== null) !== this.playing) {
      this.playing = output !== null;
      for (const { playerId, status, watcher } of this.options.session.getPlayers()) {
        if (status === 'admitted' && !watcher) this.options.session.send(playerId, { v: 1, type: 'music', playing: this.playing });
      }
    }
    const wanted = this.listeners.size > 0 ? output : null;
    if (wanted === (this.capture?.output ?? null)) return;
    this.endCapture();
    if (!wanted) return;
    try {
      this.capture = { output: wanted, running: (this.options.capture ?? captureMusic)(wanted, { packet: (bytes) => this.packet(bytes), pause: () => this.nextStream() }) };
    } catch (error) {
      console.error('[Atlas VTT Connect] The music could not be listened to:', error);
    }
  }

  private packet(bytes: Uint8Array): void {
    this.waiting.push(bytes);
    if (this.waiting.length >= MUSIC_PACKETS) this.flush();
  }

  private flush(): void {
    const packets = this.waiting;
    if (packets.length === 0) return;
    this.waiting = [];
    const message = packMusic({ stream: this.stream, first: this.sent, packets });
    this.sent += packets.length;
    for (const playerId of this.listeners) this.options.session.sendBytes(playerId, message);
  }

  private nextStream(): void {
    this.flush();
    this.stream = (this.stream + 1) % 0x10000;
    this.sent = 0;
  }

  private endCapture(): void {
    if (!this.capture) return;
    const { running } = this.capture;
    this.capture = null;
    running.stop();
    // What waited goes to nobody: pages were told that nothing plays, and would play it before the next music.
    this.waiting = [];
    this.nextStream();
  }
}
