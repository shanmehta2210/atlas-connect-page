/**
 * The moods of Atlas's Sound page, which Connect lets begin with a scene picture or an entrance. Atlas's API knows
 * nothing of them: their names are read from its files, and one is pressed by the command Atlas gives each ("Play
 * mood: Tavern"), exactly as if the GM pressed it. Without that command (sound switched off, another Atlas) there is
 * none to choose.
 */
import type { App } from 'obsidian';

const MOODS_FOLDER = 'atlas-vtt/sounds/moods';
const commandOf = (id: string): string => `atlas-vtt:sound-mood-${id}`;

export interface AtlasMood {
  id: string;
  name: string;
}

export interface AtlasMoods {
  /** The moods that can be pressed now, in the GM's order. */
  list(): Promise<AtlasMood[]>;
  /** Presses one; false where Atlas does not have it any more. */
  play(id: string): boolean;
}

interface Command {
  checkCallback?(checking: boolean): boolean | void;
}

/** The part of Obsidian's commands Connect uses; not in its public types. */
interface Commands {
  commands?: Record<string, unknown>;
  executeCommandById?(id: string): boolean;
}

export function atlasMoods(app: App): AtlasMoods {
  const commands = (): Commands => (app as unknown as { commands?: Commands }).commands ?? {};
  const has = (id: string): boolean => Object.hasOwn(commands().commands ?? {}, commandOf(id));
  const { adapter } = app.vault;
  const read = async (path: string): Promise<(AtlasMood & { order: number }) | null> => {
    try {
      const { id, name, order } = JSON.parse(await adapter.read(path)) as Record<string, unknown>;
      return typeof id === 'string' && typeof name === 'string' && has(id) ? { id, name, order: typeof order === 'number' ? order : 0 } : null;
    } catch {
      return null;
    }
  };
  return {
    list: async () => {
      if (!(await adapter.exists(MOODS_FOLDER))) return [];
      const { files } = await adapter.list(MOODS_FOLDER);
      const moods = await Promise.all(files.filter((path) => path.endsWith('.json')).map(read));
      return moods.filter((mood) => mood !== null).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)).map(({ id, name }) => ({ id, name }));
    },
    play: (id) => {
      const all = commands();
      // With Atlas's sound off its own command says no.
      if (!has(id) || (all.commands?.[commandOf(id)] as Command).checkCallback?.(true) === false) return false;
      // Pressed while another mood fades, Atlas may stumble over its own fade and answer no: the music plays all the same.
      all.executeCommandById?.(commandOf(id));
      return true;
    },
  };
}

/** The mood that begins with a boss's entrance: the one the GM called "Boss". */
export const bossMood = (moods: readonly AtlasMood[]): AtlasMood | undefined => moods.find(({ name }) => name.trim().toLowerCase() === 'boss');
