import type { App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { atlasMoods, bossMood } from '../../../src/connect/atlasMoods';

const mood = (id: string, name: string, order: number): string => JSON.stringify({ format: 1, id, name, order });

function vault(files: Record<string, string>, commands: string[], on = true) {
  const pressed = vi.fn((id: string) => commands.includes(id));
  const app = {
    vault: { adapter: { exists: async (path: string) => Object.keys(files).some((file) => file.startsWith(path)), list: async () => ({ files: Object.keys(files), folders: [] }), read: async (path: string) => files[path] } },
    commands: { commands: Object.fromEntries(commands.map((id) => [id, { checkCallback: () => on }])), executeCommandById: pressed },
  };
  return { moods: atlasMoods(app as unknown as App), pressed };
}

describe('the moods of Atlas', () => {
  const FILES = { 'atlas-vtt/sounds/moods/b.json': mood('b', ' boss ', 2), 'atlas-vtt/sounds/moods/a.json': mood('a', 'Tavern', 1), 'atlas-vtt/sounds/moods/c.json': '{', 'atlas-vtt/sounds/moods/d.json': mood('d', 'Not there yet', 0), 'atlas-vtt/sounds/moods/x.txt': '' };

  it('are those Atlas can start now, in the GM\u2019s order, and start by its own command', async () => {
    const { moods, pressed } = vault(FILES, ['atlas-vtt:sound-mood-a', 'atlas-vtt:sound-mood-b']);
    const list = await moods.list();
    expect(list).toEqual([{ id: 'a', name: 'Tavern' }, { id: 'b', name: ' boss ' }]);
    expect(bossMood(list)?.id).toBe('b');
    expect(moods.play('a')).toBe(true);
    expect(pressed).toHaveBeenCalledWith('atlas-vtt:sound-mood-a');
    expect(moods.play('d')).toBe(false);
    // Atlas stumbled over its own fade: the music plays, and is waited for.
    pressed.mockReturnValue(false);
    expect(moods.play('a')).toBe(true);
    expect(vault(FILES, ['atlas-vtt:sound-mood-a'], false).moods.play('a')).toBe(false);
  });

  it('are none without sounds or without Atlas\u2019s commands', async () => {
    expect(await vault({}, []).moods.list()).toEqual([]);
    expect(await atlasMoods({ vault: { adapter: { exists: async () => true, list: async () => ({ files: Object.keys(FILES), folders: [] }), read: async (path: keyof typeof FILES) => FILES[path] } } } as unknown as App).list()).toEqual([]);
    expect(bossMood([{ id: 'a', name: 'Boss fight' }])).toBeUndefined();
  });
});
