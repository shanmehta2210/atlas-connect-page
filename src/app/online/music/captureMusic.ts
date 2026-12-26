/**
 * Listens at a node of the GM's Atlas and makes Opus of what passes: the browser's part of sending the music
 * (`MusicSender.ts`). What the GM hears is left alone. A long silence is not sent.
 */
import { MUSIC_CHANNELS, MUSIC_PACKET_MS, MUSIC_RATE } from './musicWire';

export interface MusicSink {
  /** The next packet of the stream. */
  packet(bytes: Uint8Array): void;
  /** Silence from here on; the next packet starts a new stream. */
  pause(): void;
}

export interface MusicCapture { stop(): void }
export type CaptureMusic = (output: AudioNode, sink: MusicSink) => MusicCapture;

/** About 43 MB an hour for each player: twice as much is hardly heard, half as much is. */
export const MUSIC_BITRATE = 96_000;
/** A pause between two tracks is part of the music; after this long nothing plays. */
const SILENCE_S = 2;
/** What waits while Obsidian's window is busy, in pieces of about 10 ms. */
const PIECES_KEPT = 300;

/** Chromium's own (so Obsidian's), in no type library: a track's sound, piece by piece. */
type TrackProcessor = new (options: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: ReadableStream<AudioData> };
const processorOf = (): TrackProcessor | undefined => (window as { MediaStreamTrackProcessor?: TrackProcessor }).MediaStreamTrackProcessor;

export const canCaptureMusic = (): boolean => typeof AudioEncoder !== 'undefined' && processorOf() !== undefined;

/** Whether nothing at all sounds in a piece. */
function silent(piece: AudioData, room: { samples: Float32Array<ArrayBuffer> }): boolean {
  if (room.samples.length < piece.numberOfFrames) room.samples = new Float32Array(piece.numberOfFrames);
  const samples = room.samples.subarray(0, piece.numberOfFrames);
  for (let channel = 0; channel < piece.numberOfChannels; channel += 1) {
    piece.copyTo(samples, { planeIndex: channel, format: 'f32-planar' });
    if (samples.some((sample) => Math.abs(sample) > 1e-5)) return false;
  }
  return true;
}

export const captureMusic: CaptureMusic = (output, sink) => {
  const Processor = processorOf();
  const context = output.context as AudioContext;
  const tap = context.createMediaStreamDestination();
  const [track] = tap.stream.getAudioTracks();
  if (!Processor || !track) return { stop: () => undefined };
  let stopped = false;
  const encoder = new AudioEncoder({
    output: (chunk) => {
      if (stopped) return;
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      sink.packet(bytes);
    },
    error: (error) => {
      console.error('[Atlas VTT Connect] The music could not be sent on:', error);
      stop();
    },
  });
  encoder.configure({
    codec: 'opus', sampleRate: MUSIC_RATE, numberOfChannels: MUSIC_CHANNELS, bitrate: MUSIC_BITRATE, opus: { frameDuration: MUSIC_PACKET_MS * 1000 },
  });
  output.connect(tap);
  const reader = new Processor({ track, maxBufferSize: PIECES_KEPT }).readable.getReader();
  const room = { samples: new Float32Array(0) };
  const listen = async (): Promise<void> => {
    let quiet = SILENCE_S;
    for (;;) {
      const { value: piece, done } = await reader.read();
      if (done || stopped) { piece?.close(); return; }
      const before = quiet;
      quiet = silent(piece, room) ? quiet + piece.duration / 1e6 : 0;
      if (quiet < SILENCE_S) encoder.encode(piece);
      piece.close();
      if (before < SILENCE_S && quiet >= SILENCE_S) {
        await encoder.flush();
        if (!stopped) sink.pause();
      }
    }
  };
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    // Atlas may have closed its sound already: then nothing is connected any more.
    try { output.disconnect(tap); } catch { /* nothing to undo */ }
    track.stop();
    void reader.cancel().catch(() => undefined);
    if (encoder.state !== 'closed') encoder.close();
  };
  listen().catch((error: unknown) => {
    if (!stopped) console.error('[Atlas VTT Connect] The music could not be read:', error);
    stop();
  });
  return { stop };
};
