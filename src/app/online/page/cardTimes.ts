/**
 * The pace of a title card (`Stage.showCards`): each line comes up once the one before it was read out, a screen stays a
 * moment with its last line, then the next one takes its place. Shared with the web page, so the GM's side knows when
 * the show is over. Pure.
 */

/** A line takes this long to come up. */
export const LINE_IN_MS = 1_400;
/** The first line of a screen waits for the dark. */
export const SCREEN_IN_MS = 900;
/** How long a screen stays once its last line was read. */
const SCREEN_REST_MS = 2_600;
/** A screen goes, and the next comes. */
export const SCREEN_OUT_MS = 900;

/** How long a line is read before the next: spoken slowly, and never hurried past. */
const readMs = (line: string): number => Math.min(9_000, Math.max(2_000, 900 + line.length * 65));

export interface ScreenTimes {
  /** When each line of the screen begins to come up, from the screen's start. */
  lines: number[];
  /** When the screen begins to go. */
  end: number;
}

export function screenTimes(lines: readonly string[]): ScreenTimes {
  const starts: number[] = [];
  let at = SCREEN_IN_MS;
  for (const line of lines) {
    starts.push(at);
    at += readMs(line);
  }
  return { lines: starts, end: at + SCREEN_REST_MS };
}

/** How long the whole card takes, its last screen going included. */
export const cardsLast = (screens: readonly (readonly string[])[]): number => screens.reduce((sum, lines) => sum + screenTimes(lines).end + SCREEN_OUT_MS, 0);
