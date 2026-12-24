import { describe, expect, it } from 'vitest';
import type { TextElement } from '@atlas-vtt/api-types';
import { textBounds } from '../../../src/app/online/scene/objectBounds';
import { projectText } from '../../../src/app/online/scene/projectRecords';
import type { PlayerDrawing, PlayerText } from '../../../src/app/online/scene/sceneTypes';
import { createDrawingsLayer } from '../../../src/app/online/view/layers/drawingsLayer';
import { lineLook } from '../../../src/app/online/view/layers/lineLook';
import { textLines, textOutline } from '../../../src/app/online/view/layers/textLook';
import { createTextsLayer } from '../../../src/app/online/view/layers/textsLayer';
import { frame, RecordingSurface } from './recordingSurface';
import { playerScene } from './sceneFixtures';

const LINE = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 100, y: 0 }];
const ALL = { shows: () => true };
const text = (fields: Partial<PlayerText>): PlayerText => ({
  x: 0, y: 0, text: 'Old Mill', fontSize: 20, fontFamily: 'serif', color: '#ffffff', backgroundColor: null, padding: 0, borderRadius: 0, opacity: 1,
  width: null, height: null, align: 'center', bold: false, italic: false, rotation: 0, scale: 1, ...fields,
});

describe('a drawing\'s line, as Atlas draws it', () => {
  it('is dashed or dotted from end to end', () => {
    const dashes = lineLook({ points: LINE, width: 5, dash: 'dashed' }).pieces;
    expect(dashes).toHaveLength(4);
    expect([dashes[0]![0], dashes[3]!.at(-1)]).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    const dots = lineLook({ points: LINE, width: 5, dash: 'dotted' }).pieces;
    expect(dots.map((dot) => dot.length)).toEqual(Array.from({ length: 11 }, () => 1));
    expect(dots.map(([dot]) => Math.round(dot!.x))).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  });

  it('stops at its arrowheads, which point where it goes', () => {
    const one = lineLook({ points: LINE, width: 5, ends: 'end' });
    expect(one.heads).toEqual([[{ x: 100, y: 0 }, { x: 80, y: -8.75 }, { x: 80, y: 8.75 }]]);
    expect(one.pieces).toEqual([[{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 80, y: 0 }]]);
    const both = lineLook({ points: LINE, width: 5, ends: 'both' });
    expect(both.heads.map(([tip]) => tip)).toEqual([{ x: 100, y: 0 }, { x: 0, y: 0 }]);
    expect([both.pieces[0]![0], both.pieces[0]!.at(-1)]).toEqual([{ x: 20, y: 0 }, { x: 80, y: 0 }]);
  });

  it('reaches the map so, and a plain line as before', () => {
    const drawing = (fields: Partial<PlayerDrawing>): PlayerDrawing => ({ type: 'pen', order: 1, points: LINE, color: '#ff0000', width: 5, opacity: 1, icon: null, ...fields });
    const calls = (fields: Partial<PlayerDrawing>): string[] => {
      const surface = new RecordingSurface();
      createDrawingsLayer().draw(surface, frame(playerScene({ drawings: { a: drawing(fields) } })));
      return surface.calls.map((call) => call.op).filter((op) => op === 'paths' || op === 'circle');
    };
    expect(calls({})).toEqual(['paths']);
    expect(calls({ dash: 'dashed', ends: 'end' })).toEqual(['paths', 'paths']);
    expect(calls({ dash: 'dotted' })).toHaveLength(11);
  });
});

describe('a map text, as Atlas draws it', () => {
  it('goes to players with its outline and the places it was broken at, and with none that are not', () => {
    const element = (fields: object): TextElement => ({ id: 't', kind: 'text', x: 0, y: 0, text: 'Old Mill', fontSize: 20, fontFamily: 'serif', color: '#ffffff', ...fields } as TextElement);
    expect(projectText(element({ outline: true, width: 50, breaks: [4] }), ALL)).toMatchObject({ outline: true, width: 50, breaks: [4] });
    const plain = projectText(element({ outline: true, backgroundColor: '#000000', breaks: [4] }), ALL)!;
    expect(['outline' in plain, 'breaks' in plain]).toEqual([false, false]);
    expect('breaks' in projectText(element({ width: 50, breaks: [4, 2] }), ALL)!).toBe(false);
  });

  it('is broken where Atlas broke it, else between words, and never without a width', () => {
    const wide = (part: string): number => part.length * 10;
    expect(textLines({ text: 'the old mill\nburnt', width: 80, breaks: [4] }, wide)).toEqual(['the', 'old mill', 'burnt']);
    expect(textLines({ text: 'the old mill\nburnt', width: 80 }, wide)).toEqual(['the old', 'mill', 'burnt']);
    expect(textLines({ text: 'the old mill', width: null }, wide)).toEqual(['the old mill']);
  });

  it('is outlined dark round a light colour and light round a dark one, once its letters are large enough to see', () => {
    expect(textOutline(text({ outline: true }), 20)).toEqual({ color: 'rgba(21, 18, 15, 0.85)', width: 2 });
    expect(textOutline(text({ outline: true, color: '#201010' }), 20)!.color).toBe('rgba(247, 241, 227, 0.85)');
    expect([textOutline(text({ outline: true }), 11), textOutline(text({}), 20)]).toEqual([undefined, undefined]);
  });

  it('is measured again once its font has come', () => {
    let measured = 0;
    let fonts = 0;
    const surface = new RecordingSurface();
    surface.measureText = (line: string): number => { measured++; return line.length; };
    const layer = createTextsLayer({ fonts: () => fonts });
    const scene = frame(playerScene({ texts: { t: text({}) } }));
    layer.draw(surface, scene);
    layer.draw(surface, scene);
    expect(measured).toBe(1);
    fonts = 1;
    layer.draw(surface, scene);
    expect(measured).toBe(2);
  });

  it('is taken as tall as its wrapped lines where parts of the map are kept from players', () => {
    const element = { id: 't', kind: 'text', x: 0, y: 0, text: 'one two three four', fontSize: 10, fontFamily: 'serif', color: '#ffffff', width: 60 } as TextElement;
    const one = textBounds({ ...element, text: 'one' });
    const wrapped = textBounds(element);
    expect([one.height, wrapped.width]).toEqual([12.5, 60]);
    expect(wrapped.height).toBeGreaterThan(12.5 * 3);
    expect(textBounds({ ...element, breaks: [4, 8] } as TextElement).height).toBe(12.5 * 3);
  });
});
