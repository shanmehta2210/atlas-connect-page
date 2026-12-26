// online-client/musicPlayer.mts
/** Plays the GM's music as it arrives: each message's Opus is decoded and laid end to end on the page's sound clock. */
import { MUSIC_CHANNELS, MUSIC_RATE, unpackMusic } from '../src/app/online/music/musicWire';
import { MusicSchedule } from '../src/app/online/page/musicSchedule';

const CONFIG = { codec: 'opus', sampleRate: MUSIC_RATE, numberOfChannels: MUSIC_CHANNELS } as const;
/** The longest the music fades when the GM ends it, in seconds. */
const LONGEST_FADE = 1;

/** Whether this browser can play it: Safari only from version 26 on. */
export async function playsMusic(): Promise<boolean> {
  if (typeof AudioDecoder === 'undefined' || typeof AudioContext === 'undefined') return false;
  try {
    return (await AudioDecoder.isConfigSupported(CONFIG)).supported === true;
  } catch {
    return false;
  }
}

interface Piece { frames: number; buffer: AudioBuffer }

/** `onState`: the browser holds its sound back, or lets it go. */
export class MusicPlayer {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private decoder: AudioDecoder | null = null;
  private schedule = new MusicSchedule<Piece>(MUSIC_RATE);
  private readonly sources = new Set<AudioBufferSourceNode>();
  private stream: number | null = null;
  private count = 0;

  constructor(private volume: number, private readonly onState: () => void) {}

  /** The browser plays no sound before the player has touched the page. */
  get held(): boolean { return this.context !== null && this.context.state !== 'running'; }

  receive(data: unknown): void {
    const chunk = unpackMusic(data);
    if (!chunk || this.volume === 0) return;
    this.open();
    // What comes while the sound is held back is let go: it would all play at once later.
    if (this.held) return;
    if (chunk.stream !== this.stream) {
      this.stream = chunk.stream;
      this.start(this.schedule.rest(this.now()));
      this.schedule.renew();
    }
    if (this.decoder?.state !== 'configured') this.newDecoder();
    for (const data of chunk.packets) {
      // Its own count: the decoder only needs the times to grow.
      this.decoder?.decode(new EncodedAudioChunk({ type: 'key', timestamp: this.count * 1000, data }));
      this.count += 1;
    }
  }

  /** Tries to let the sound go; only counts in the moment of a click or a key. */
  wake(): void {
    if (this.held) void this.context?.resume().then(this.onState, () => undefined);
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.context) this.gain?.gain.setTargetAtTime(loudness(volume), this.context.currentTime, 0.03);
    if (volume === 0) this.end();
  }

  /** The GM's music ended, or is not sent any more: what is here fades. */
  end(): void {
    const { context, gain } = this;
    this.stream = null;
    if (!context || !gain) return;
    this.start(this.schedule.rest(this.now()));
    const left = Math.min(LONGEST_FADE, Math.max(0, this.schedule.end / MUSIC_RATE - context.currentTime));
    gain.gain.cancelScheduledValues(context.currentTime);
    gain.gain.setTargetAtTime(0, context.currentTime, left / 4 + 0.01);
    for (const source of this.sources) source.stop(context.currentTime + left + 0.05);
    this.gain = null;
    this.schedule = new MusicSchedule<Piece>(MUSIC_RATE, this.schedule.needs);
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
  }

  private open(): void {
    if (!this.context) {
      // Left as the page's own sound (no `audioSession` of its own): said to be playback, an iPhone would end the call the
      // table talks over. Its ring switch silences the music in return.
      this.context = new AudioContext({ sampleRate: MUSIC_RATE, latencyHint: 'playback' });
      this.context.addEventListener('statechange', () => this.onState());
      if (this.held) this.onState();
      this.wake();
    }
    if (!this.gain) {
      this.gain = this.context.createGain();
      this.gain.gain.value = loudness(this.volume);
      this.gain.connect(this.context.destination);
    }
  }

  private now(): number { return Math.ceil((this.context?.currentTime ?? 0) * MUSIC_RATE); }

  private newDecoder(): void {
    const decoder = new AudioDecoder({
      output: (data) => {
        if (this.decoder === decoder) this.decoded(data);
        data.close();
      },
      error: (error) => {
        console.warn('[Atlas online] the music could not be read', error);
        if (this.decoder === decoder) this.decoder = null;
      },
    });
    decoder.configure(CONFIG);
    this.decoder = decoder;
  }

  private decoded(data: AudioData): void {
    const { context } = this;
    if (!context || data.sampleRate !== MUSIC_RATE || data.numberOfFrames === 0) return;
    const frames = data.numberOfFrames;
    const buffer = context.createBuffer(MUSIC_CHANNELS, frames, MUSIC_RATE);
    for (let channel = 0; channel < MUSIC_CHANNELS; channel += 1) {
      const samples = new Float32Array(frames);
      data.copyTo(samples, { planeIndex: Math.min(channel, data.numberOfChannels - 1), format: 'f32-planar' });
      buffer.copyToChannel(samples, channel);
    }
    this.start(this.schedule.put({ frames, buffer }, this.now()));
  }

  private start(placed: ReturnType<MusicSchedule<Piece>['put']>): void {
    const { context, gain } = this;
    if (!context || !gain) return;
    for (const { piece, at } of placed) {
      const source = context.createBufferSource();
      source.buffer = piece.buffer;
      source.connect(gain);
      source.addEventListener('ended', () => {
        source.disconnect();
        this.sources.delete(source);
      });
      this.sources.add(source);
      source.start(at / MUSIC_RATE);
    }
  }
}

/** A slider reads as loudness does when the gain goes with its square. */
const loudness = (volume: number): number => (volume / 100) ** 2;
