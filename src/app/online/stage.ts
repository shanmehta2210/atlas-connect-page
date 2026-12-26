/**
 * What the GM lays over the players' map for the length of a session: the picture of a place (a scene played in the
 * mind's eye, with the heroes' portraits under it, while the map and everybody's sheets stay where they are), and
 * someone's entrance (their art and name over the whole screen for a few seconds). Every scene in use carries it to its
 * players (`PlayerScene.stage`), so its files reach them as the map does. Cleared when hosting stops.
 */

import { SCENE_LIMITS } from './scene/sceneLimits';

/** The picture of a place. */
export interface StagePicture {
  /** The vault path of the image; never sent. */
  path: string;
  /** What players read as it comes up; empty for nothing. */
  title: string;
}

/** Someone's entrance, as the GM asks for it. */
export interface EntranceAsked {
  /** The vault path of their art; never sent. */
  path: string;
  name: string;
  /** A line under the name; empty for none. */
  line: string;
  /** The colour of the token's ring; null for art that is shown without one. */
  ring: string | null;
}

export interface StageEntrance extends EntranceAsked {
  /** Tells one entrance from the next: the same one asked for again plays again. */
  id: number;
}

export interface StageSource {
  picture(): StagePicture | null;
  entrance(): StageEntrance | null;
  /** Calls `listener` when either changes; returns the stop. */
  subscribe(listener: () => void): () => void;
}

/** How long an entrance stays in the players' scene: the show itself is shorter (`ENTRANCE_MS`), its art may be a while on its way. */
export const ENTRANCE_KEPT_MS = 12_000;
const cut = (text: string): string => text.trim().slice(0, SCENE_LIMITS.stageText);

export class Stage implements StageSource {
  private shown: StagePicture | null = null;
  private entering: StageEntrance | null = null;
  private timer: number | undefined;
  private count = 0;
  private readonly titles = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  picture(): StagePicture | null {
    return this.shown;
  }

  entrance(): StageEntrance | null {
    return this.entering;
  }

  showPicture(picture: StagePicture | null): void {
    if (!picture && !this.shown) return;
    this.shown = picture ? { path: picture.path, title: cut(picture.title) } : null;
    if (this.shown) {
      this.titles.delete(this.shown.path);
      this.titles.set(this.shown.path, this.shown.title);
    }
    this.emit();
  }

  /** The pictures shown since Obsidian started, the latest first, and what each was called. */
  recent(): string[] {
    return [...this.titles.keys()].reverse();
  }

  titleOf(path: string): string {
    return this.titles.get(path) ?? '';
  }

  enter(asked: EntranceAsked): void {
    window.clearTimeout(this.timer);
    // Never one an earlier session of this Obsidian or the last one used: a page still open would think it played.
    this.count = Math.max(this.count + 1, Date.now());
    this.entering = { id: this.count, path: asked.path, name: cut(asked.name), line: cut(asked.line), ring: asked.ring };
    this.timer = window.setTimeout(() => this.endEntrance(), ENTRANCE_KEPT_MS);
    this.emit();
  }

  endEntrance(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.entering) return;
    this.entering = null;
    this.emit();
  }

  /** Hosting stopped: the next session starts with neither. */
  clear(): void {
    this.endEntrance();
    this.showPicture(null);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('[Atlas VTT Connect] A stage listener failed:', error);
      }
    }
  }
}

/** The one stage of this Obsidian window's hosting. */
export const stage = new Stage();
