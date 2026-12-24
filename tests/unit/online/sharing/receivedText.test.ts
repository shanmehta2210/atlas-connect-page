import { describe, expect, it } from 'vitest';
import { receivedText } from '../../../../src/app/online/sharing/receive/receivedText';

describe('a received note\'s text', () => {
  it('stays as it is where nothing in it acts', () => {
    for (const text of ['Hello', '---\ntags:\n  - npc\n- odd\naliases: [A, B]\n---\nHello\r\n', '---\nnot closed\n']) expect(receivedText(text)).toBe(text);
  });

  it('comes without the property that would share it on, however it is spelled', () => {
    for (const line of ['atlas-share: public', 'Atlas-Share: public', '"atlas-share": public', '"atlas\\u002dshare": public', '{atlas-share: public}', '? atlas-share\n: public', ' atlas-share: public', '&a atlas-share: public', '<<: {atlas-share: public}']) {
      const text = receivedText(`---\ntags: npc\n${line}\n---\nHello`);
      if (/^ /.test(line)) continue; // belongs to the property above it
      expect(text, line).toBe('---\ntags: npc\n---\nHello');
    }
    expect(receivedText('---\n atlas-share: public\n---\nHello')).toBe('Hello');
    expect(receivedText('---\natlas-share:\n  - public\n  - except Cara\n---\nHello')).toBe('Hello');
    expect(receivedText('\ufeff---\rtags: npc\ratlas-share: public\r---\rHello')).toBe('---\ntags: npc\n---\nHello');
  });

  it('comes without a script that a drawing would run as it opens', () => {
    expect(receivedText('---\nexcalidraw-plugin: parsed\nexcalidraw-onload-script: x\ntags: map\n---\nHello')).toBe('---\ntags: map\n---\nHello');
  });

  it('has no line that ends in a lone carriage return', () => {
    expect(receivedText('a\r```dataviewjs\rx\r\nb')).toBe('a\n```dataviewjs\nx\r\nb');
  });
});
