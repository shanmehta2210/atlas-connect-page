import { describe, expect, it } from 'vitest';
import { ConditionTexts, readConditions, withConditionTexts } from '../../../src/connect/conditionTexts';

const NOTE = `---
type: rules
---
Some words before.

# Conditions
What this note is for.

## Hidden
Rolls against you have **disadvantage**, see [[Rogue|the rogue]].

- Ends when you *attack*.

## Empty

### Slow #
It acts on its next spotlight.
%% for me %%
`;

describe('the note that says what conditions do', () => {
  it('reads a condition per heading, as plain text, and leaves out a heading that says nothing', () => {
    expect(readConditions(NOTE)).toEqual([
      { name: 'Hidden', text: 'Rolls against you have disadvantage, see the rogue.\nEnds when you attack.' },
      { name: 'Slow', text: 'It acts on its next spotlight.' },
    ]);
  });

  it('gives a collection its texts by name, whatever the case, hears a change of the note, and knows none without a note', async () => {
    let text = NOTE;
    const heard: Array<(file: { name: string }) => void> = [];
    const on = (event: string, listener: (file: { name: string }) => void): object => { if (event === 'modify') heard.push(listener); return {}; };
    let there = true;
    const app = { vault: { on, offref: () => undefined, cachedRead: () => Promise.resolve(text) }, metadataCache: { on, offref: () => undefined, getFirstLinkpathDest: () => (there ? { name: 'Conditions.md' } : null) } };
    const texts = new ConditionTexts(app as never);
    await Promise.resolve();
    await Promise.resolve();
    const definitions = [{ id: 'a', name: 'SLOW' }, { id: 'b', name: 'Burning' }] as never;
    expect(withConditionTexts(definitions, texts)).toEqual([{ id: 'a', name: 'SLOW', text: 'It acts on its next spotlight.' }, { id: 'b', name: 'Burning' }]);
    let changed = 0;
    texts.onChange(() => { changed += 1; });
    text = '# Burning\nIt hurts.';
    for (const listener of heard) { listener({ name: 'Other.md' }); listener({ name: 'Conditions.md' }); }
    await new Promise((done) => { setTimeout(done, 0); });
    expect([changed, texts.of('burning'), texts.of('slow'), texts.all().length]).toEqual([1, 'It hurts.', null, 1]);
    there = false;
    for (const listener of heard) listener({ name: 'Conditions.md' });
    await new Promise((done) => { setTimeout(done, 0); });
    expect([changed, texts.all()]).toEqual([2, []]);
    texts.dispose();
  });
});
