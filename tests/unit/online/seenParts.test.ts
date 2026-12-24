import type { TextElement } from '@atlas-vtt/api-types';
import { describe, expect, it } from 'vitest';
import type { Shows } from '../../../src/app/online/scene/FogCoverage';
import { projectText } from '../../../src/app/online/scene/projectRecords';

const text = (words: string, extra: Partial<TextElement> & { breaks?: number[] } = {}): TextElement => ({
  id: 't', kind: 'text', x: 500, y: 100, text: words, fontSize: 20, fontFamily: 'serif', color: '#000000', ...extra,
} as TextElement);
/** Everything left of `x` is seen, the rest dark. */
const leftOf = (edge: number): Shows => ({ shows: ({ x, width }) => x + width < edge });
const words = (element: TextElement, visible: Shows): string | undefined => projectText(element, visible)?.text;

describe('a text players see a part of', () => {
  it('is sent with other letters where they do not see it, as long and about as wide', () => {
    const secret = 'Ambush: the vicar is the lich';
    const sent = words(text(secret), leftOf(480))!;
    expect(sent.startsWith('Ambush:')).toBe(true);
    expect(sent).not.toContain('lich');
    expect(sent).not.toContain('is the');
    expect(sent).toHaveLength(secret.length);
    // Its spaces stay, so it breaks where it did.
    expect([...sent].map((letter) => letter === ' ')).toEqual([...secret].map((letter) => letter === ' '));
  });

  it('is sent whole where all of it is seen, and not at all where nothing is', () => {
    expect(words(text('Old mill'), leftOf(2000))).toBe('Old mill');
    expect(words(text('Old mill'), leftOf(100))).toBeUndefined();
  });

  it('knows the lines of a wrapped one by where Atlas broke it, or would', () => {
    const long = 'The first words here and the hidden ending there';
    const above: Shows = { shows: ({ y, height }) => y + height < 100 };
    const sent = words(text(long, { width: 250, breaks: [25] }), above)!;
    expect(sent.slice(0, 20)).toBe('The first words here');
    expect(sent).not.toContain('ending');
    expect(sent).toHaveLength(long.length);
    expect(projectText(text(long, { width: 250, breaks: [25] }), above)).toMatchObject({ breaks: [25] });
    const unbroken = words(text(long, { width: 250 }), above)!;
    expect(unbroken.slice(0, 15)).toBe('The first words');
    expect(unbroken).not.toContain('ending');
  });

  it('covers its lines one by one, turned or not', () => {
    const above: Shows = { shows: ({ y, height }) => y + height < 92 };
    expect(words(text('Gate\nTrap'), above)).toBe('Gate\nOlop'.replace('Olop', 'Oloo'));
    const beside: Shows = { shows: ({ x, width }) => x + width < 492 };
    const turned = words(text('Trap\nGate', { rotation: 90 }), beside)!;
    expect(turned.split('\n')[1]).toBe('Gate');
    expect(turned.split('\n')[0]).not.toBe('Trap');
  });
});
