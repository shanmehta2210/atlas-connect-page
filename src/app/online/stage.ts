/**
 * What the GM lays over the players' map for the length of a session: the picture of a place (a scene played in the
 * mind's eye, with the heroes' portraits under it and whoever they meet standing over them, while the map and
 * everybody's sheets stay where they are), someone's entrance (their art and name over the whole screen for a few
 * seconds), a title card (lines on black), and a hero's death move. Every scene in use carries it to its players
 * (`PlayerScene.stage`), so its files reach them as the map does. Cleared when hosting stops.
 */
import type { BoardWeather } from './scene/boardTypes';
import { SCENE_LIMITS } from './scene/sceneLimits';
import type { FateMove } from './scene/sceneTypes';
import { cardsLast } from './page/cardTimes';

/** What the GM gave a picture the last time, and is offered again. */
export interface PictureLook {
  title: string;
  /** The id of the mood of Atlas's that starts with it. */
  mood?: string;
  weather?: BoardWeather;
}

/** The picture of a place. */
export interface StagePicture extends PictureLook {
  /** The vault path of the image; never sent. */
  path: string;
}

/** Someone the heroes meet, as the GM asks for them. */
export interface PersonAsked {
  /** The vault path of their art; never sent. */
  path: string;
  name: string;
  /** The colour of the token's ring; null for art that is shown without one. */
  ring: string | null;
  /** Whether players read the name; until then it is "???". */
  known: boolean;
  /** The token they are, where they are one. */
  token?: string;
}

export interface StagePerson extends PersonAsked {
  id: string;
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
  /** How long pages wait before it begins, in milliseconds: until the music that starts with it has reached them. */
  after?: number;
}

export interface StageEntrance extends EntranceAsked {
  /** Tells one entrance from the next: the same one asked for again plays again. */
  id: number;
}

/** A title card: screens of lines that come up one after another. */
export interface StageCards {
  id: number;
  screens: string[][];
  /** The last screen stays until the GM takes it away. */
  stays: boolean;
}

/** A hero's death move, for everyone to see. */
export interface FateTold {
  /** The vault path of the hero's art; null where their token has none. Never sent. */
  path: string | null;
  name: string;
  ring: string | null;
  move: FateMove;
  /** What the dice show; none for a move without dice. */
  hope?: number;
  fear?: number;
  /** Whether the hero keeps a scar; absent where the move leaves none, or the level is not known. */
  scar?: boolean;
}

export interface StageFate extends FateTold {
  id: number;
}

export interface StageSource {
  picture(): StagePicture | null;
  entrance(): StageEntrance | null;
  people(): readonly StagePerson[];
  cards(): StageCards | null;
  fate(): StageFate | null;
  /** Calls `listener` when any of it changes; returns the stop. */
  subscribe(listener: () => void): () => void;
}

/** What outlasts Obsidian: how each picture was shown last, and the title cards the GM keeps. */
export interface StageMemory {
  looks: Record<string, PictureLook>;
  cards: string[];
}

/** How long an entrance stays in the players' scene: the show itself is shorter (`ENTRANCE_MS`), its art may be a while on its way. */
export const ENTRANCE_KEPT_MS = 14_000;
/** The same for a death move, and what a title card has beyond its own time. */
export const FATE_KEPT_MS = 18_000;
export const CARDS_SPARE_MS = 4_000;
/** The most pictures remembered, and the most title cards kept. */
const MOST_LOOKS = 100;
const MOST_CARDS = 30;
const cut = (text: string, most: number = SCENE_LIMITS.stageText): string => text.trim().slice(0, most);

/** The text of a title card as screens of lines: an empty line begins the next screen. */
export function screensOf(text: string): string[][] {
  return text.split(/\n[ \t\r]*\n/).map((screen) => screen.split('\n').map((line) => cut(line, SCENE_LIMITS.cardText)).filter(Boolean).slice(0, SCENE_LIMITS.cardLines))
    .filter((screen) => screen.length > 0).slice(0, SCENE_LIMITS.cardScreens);
}

/** Something that is over by itself after a while. */
class Passing<T extends { id: number }> {
  private now: T | null = null;
  private timer: number | undefined;

  constructor(private readonly changed: () => void) {}

  current(): T | null {
    return this.now;
  }

  /** `ms` null: until it is ended. */
  begin(value: T, ms: number | null): void {
    window.clearTimeout(this.timer);
    this.now = value;
    this.timer = ms === null ? undefined : window.setTimeout(() => this.end(), ms);
    this.changed();
  }

  end(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.now) return;
    this.now = null;
    this.changed();
  }
}

export class Stage implements StageSource {
  private shown: StagePicture | null = null;
  private readonly entering = new Passing<StageEntrance>(() => this.emit());
  private readonly titled = new Passing<StageCards>(() => this.emit());
  private readonly fated = new Passing<StageFate>(() => this.emit());
  private persons: StagePerson[] = [];
  private count = 0;
  private looks = new Map<string, PictureLook>();
  private kept: string[] = [];
  private save: ((memory: StageMemory) => void) | null = null;
  private readonly listeners = new Set<() => void>();

  picture(): StagePicture | null {
    return this.shown;
  }

  entrance(): StageEntrance | null {
    return this.entering.current();
  }

  people(): readonly StagePerson[] {
    return this.persons;
  }

  cards(): StageCards | null {
    return this.titled.current();
  }

  fate(): StageFate | null {
    return this.fated.current();
  }

  // ── The picture of a place, and who stands there ───────────────────────

  /** Another place is another company: whoever stood in the last picture goes with it. */
  showPicture(picture: StagePicture | null): void {
    if (!picture && !this.shown) return;
    if (picture?.path !== this.shown?.path) this.persons = [];
    this.shown = picture ? { ...picture, title: cut(picture.title) } : null;
    if (this.shown) {
      const { path, ...look } = this.shown;
      this.looks.delete(path);
      this.looks.set(path, look);
      while (this.looks.size > MOST_LOOKS) this.looks.delete(this.looks.keys().next().value!);
      this.remember();
    }
    this.emit();
  }

  /** The pictures shown before, the latest first. */
  recent(): string[] {
    return [...this.looks.keys()].reverse();
  }

  /** How a picture was shown the last time; no name and nothing else for a new one. */
  lookOf(path: string): PictureLook {
    return this.looks.get(path) ?? { title: '' };
  }

  /** Stands someone in the picture; the token that stands there already takes the new name. Only while there is a picture. */
  addPerson(asked: PersonAsked): void {
    if (!this.shown) return;
    const person: StagePerson = { ...asked, name: cut(asked.name), id: `p${this.nextId()}` };
    const at = asked.token === undefined ? -1 : this.persons.findIndex(({ token }) => token === asked.token);
    if (at >= 0) this.persons = this.persons.map((each, index) => (index === at ? { ...person, id: each.id } : each));
    else this.persons = [...this.persons, person].slice(-SCENE_LIMITS.stagePeople);
    this.emit();
  }

  /** Players learn who it is, or read "???" again. */
  tellName(id: string, known: boolean): void {
    this.persons = this.persons.map((person) => (person.id === id ? { ...person, known } : person));
    this.emit();
  }

  /** Takes someone out of the picture; without an id, everyone. */
  removePerson(id?: string): void {
    const left = id === undefined ? [] : this.persons.filter((person) => person.id !== id);
    if (left.length === this.persons.length) return;
    this.persons = left;
    this.emit();
  }

  // ── What passes ────────────────────────────────────────────────────────

  enter(asked: EntranceAsked): void {
    const { path, ring, after } = asked;
    this.entering.begin({ id: this.nextId(), path, name: cut(asked.name), line: cut(asked.line), ring, ...(after ? { after } : {}) }, ENTRANCE_KEPT_MS);
  }

  endEntrance(): void {
    this.entering.end();
  }

  /** Shows a title card; false where its text has no line. */
  showCards(text: string, stays: boolean): boolean {
    const screens = screensOf(text);
    if (screens.length === 0) return false;
    this.titled.begin({ id: this.nextId(), screens, stays }, stays ? null : cardsLast(screens) + CARDS_SPARE_MS);
    return true;
  }

  endCards(): void {
    this.titled.end();
  }

  tellFate(told: FateTold): void {
    this.fated.begin({ ...told, name: cut(told.name), id: this.nextId() }, FATE_KEPT_MS);
  }

  /** Hosting stopped: the next session starts with none of it. */
  clear(): void {
    this.entering.end();
    this.titled.end();
    this.fated.end();
    this.showPicture(null);
  }

  // ── What outlasts Obsidian ─────────────────────────────────────────────

  /** Takes up what was remembered, and tells `save` of every change from now on. */
  useMemory(memory: StageMemory, save: (memory: StageMemory) => void): void {
    this.looks = new Map(Object.entries(memory.looks));
    this.kept = [...memory.cards];
    this.save = save;
  }

  /** The title cards the GM keeps, the latest first. */
  keptCards(): readonly string[] {
    return this.kept;
  }

  /** Keeps a title card, in place of the one it was made from. */
  keepCards(text: string, instead?: string): void {
    const kept = text.trim();
    if (!kept) return;
    this.kept = [kept, ...this.kept.filter((each) => each !== kept && each !== instead)].slice(0, MOST_CARDS);
    this.remember();
  }

  dropCards(text: string): void {
    this.kept = this.kept.filter((each) => each !== text);
    this.remember();
  }

  private remember(): void {
    this.save?.({ looks: Object.fromEntries(this.looks), cards: [...this.kept] });
  }

  /** Never one an earlier session of this Obsidian or the last one used: a page still open would think it played. */
  private nextId(): number {
    this.count = Math.max(this.count + 1, Date.now());
    return this.count;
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
