import { afterEach, describe, expect, it, vi } from 'vitest';
import { heroNumbers, readNumbers, withNumber } from '../../../src/connect/heroNumbers';
import { ConnectSettingsStore } from '../../../src/connect/settingsStore';
import { memoryKeyValueStore } from '../../../src/app/online/sharing/identity/deviceKeys';
import { fakeDataPlugin } from './fakeDataPlugin';

afterEach(() => { vi.useRealTimers(); });

describe('the numbers heroes keep beside their abilities', () => {
  it('belong to a hero each', () => {
    const numbers = heroNumbers();
    numbers.set('Mira.md', 'shell', 7);
    numbers.set('Mira.md', 'wave', 6);
    numbers.set('Tom.md', 'shell', 3);
    expect([numbers.of('Mira.md'), numbers.of('Tom.md'), numbers.of('Nobody.md'), numbers.of('constructor')]).toEqual([{ shell: 7, wave: 6 }, { shell: 3 }, {}, {}]);
  });

  it('are read from a settings file as far as they are whole numbers', () => {
    expect(readNumbers({ 'Mira.md': { shell: 7, wave: 'six', half: 1.5 }, 'Tom.md': [], 'Ada.md': null, 'Empty.md': {} })).toEqual({ 'Mira.md': { shell: 7 } });
    expect([readNumbers(undefined), readNumbers('x'), readNumbers([1])]).toEqual([{}, {}, {}]);
  });

  it('are forgotten for the heroes set longest ago once there are very many', () => {
    let numbers = {};
    for (let at = 0; at < 205; at += 1) numbers = withNumber(numbers, `Hero ${at}.md`, 'shell', 1);
    numbers = withNumber(numbers, 'Hero 5.md', 'wave', 4);
    const kept = Object.keys(numbers);
    expect([kept.length, kept.includes('Hero 4.md'), kept.at(-1)]).toEqual([200, false, 'Hero 5.md']);
  });

  it("are saved with Connect's settings and there again after a restart", async () => {
    vi.useFakeTimers();
    const plugin = fakeDataPlugin({ online: { playerName: 'GM' }, heroes: { 'Tom.md': { shell: 3 } } });
    const store = await ConnectSettingsStore.load(plugin, memoryKeyValueStore());
    expect(store.heroes.of('Tom.md')).toEqual({ shell: 3 });
    store.heroes.set('Mira.md', 'shell', 7);
    expect(plugin.saved).toHaveLength(0);
    vi.advanceTimersByTime(500);
    expect(plugin.saved.at(-1)).toMatchObject({ online: { playerName: 'GM' }, heroes: { 'Tom.md': { shell: 3 }, 'Mira.md': { shell: 7 } } });
    const again = await ConnectSettingsStore.load(fakeDataPlugin(plugin.saved.at(-1)), memoryKeyValueStore());
    expect(again.heroes.of('Mira.md')).toEqual({ shell: 7 });
  });

  it('leave no trace in the settings of a GM whose heroes keep none', async () => {
    vi.useFakeTimers();
    const plugin = fakeDataPlugin(null);
    const store = await ConnectSettingsStore.load(plugin, memoryKeyValueStore());
    store.set({ playerName: 'GM' });
    vi.advanceTimersByTime(500);
    expect(plugin.saved.at(-1)).not.toHaveProperty('heroes');
  });
});
