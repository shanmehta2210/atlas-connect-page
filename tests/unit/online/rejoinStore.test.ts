import { describe, expect, it } from 'vitest';
import { dropRejoin, keepRejoin, REJOIN_KEY, takeRejoin } from '../../../src/app/online/page/rejoinStore';

const memory = () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
  return { kept, open: () => storage };
};

describe('joining again after the page was loaded anew', () => {
  it('goes by the name the player had in this session, once', () => {
    const { kept, open } = memory();
    keepRejoin(open, 'gm-one', 'Anna');
    expect([takeRejoin(open, 'gm-one'), takeRejoin(open, 'gm-one'), kept.size]).toEqual(['Anna', null, 0]);
  });

  it('is not done for another session, one that ended, or anything else kept there', () => {
    const { kept, open } = memory();
    keepRejoin(open, 'gm-one', 'Anna');
    expect(takeRejoin(open, 'gm-two')).toBeNull();
    keepRejoin(open, 'gm-one', 'Anna');
    dropRejoin(open);
    expect(takeRejoin(open, 'gm-one')).toBeNull();
    for (const odd of ['{', '"gm-one"', '["gm-one"]', '["gm-one", 5]', '["gm-one", "  "]']) {
      kept.set(REJOIN_KEY, odd);
      expect(takeRejoin(open, 'gm-one')).toBeNull();
    }
  });

  it('leaves the player to the form where the browser keeps nothing', () => {
    const closed = () => { throw new Error('denied'); };
    expect(() => { keepRejoin(closed, 'gm-one', 'Anna'); dropRejoin(closed); }).not.toThrow();
    expect(takeRejoin(closed, 'gm-one')).toBeNull();
  });
});
