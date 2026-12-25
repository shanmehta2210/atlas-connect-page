/** The second way in as a session gets it: opened where the GM wants one, and tried from outside while the session runs. */
import { Notice } from 'obsidian';
import type { OpenDoor } from '../../app/online/transport/waysIn';
import { doorAnswers, openDoor } from './openDoor';

const STILL = 'Everyone whose network lets a direct connection through joins as always.';

/** The session's second way in; null where the GM wants none, or where it did not open (the GM is told why). */
export async function secondWayIn(wanted: boolean, open: () => Promise<OpenDoor> = openDoor, answers: typeof doorAnswers = doorAnswers): Promise<OpenDoor | null> {
  if (!wanted) return null;
  try {
    const door = await open();
    let running = true;
    const watched: OpenDoor = { ...door, close: () => { running = false; door.close(); } };
    void answers(door.address, () => running).then((ms) => {
      if (ms === null && running) new Notice(`The second way in is open, but does not answer from outside. ${STILL}`, 20_000);
    });
    return watched;
  } catch (error) {
    new Notice(`The second way in did not open: ${error instanceof Error ? error.message : String(error)} ${STILL}`, 20_000);
    return null;
  }
}
