import { describe, expect, it } from 'vitest';
import { hiddenParts, resourceBlocks, resourceKey, trackedFields } from '../../../packages/atlas-host/src/sheets/templateCards';

const template = (over: Record<string, unknown> = {}) => ({
  format: 'atlas-statblock-template', id: 'boat-1',
  fields: [
    { key: 'name', label: 'Name', type: 'text' }, { key: 'crew', label: 'Crew', type: 'number', tracks: { counts: 'up' } }, { key: 'hull_points', label: 'Hull', type: 'number' },
    { key: 'cargo', label: 'Cargo', type: 'text' }, { key: 'secret', label: 'Secret', type: 'text' }, { key: 'summary', label: 'Summary', type: 'text', formula: '{secret} aboard' }, { key: 'speed', label: 'Speed', type: 'number' },
  ],
  layout: {
    blocks: [
      { id: 'top', type: 'section', heading: 'Below: {secret}', blocks: [{ id: 'cargo', type: 'property', field: 'cargo' }, { id: 'sec', type: 'property', field: 'secret' }] },
      { id: 'hull', type: 'track', field: 'hull_points', counts: 'down', look: 'secret' }, { id: 'sum', type: 'text', text: 'Carries {summary}' }, { id: 'plain', type: 'text', text: 'secret is only a word here' },
      { id: 'numbers', type: 'metric', fields: ['speed', 'crew'] }, { id: 'bar', type: 'track', field: 'speed', resource: 'hp' },
    ],
  },
  ...over,
});

describe("what a template says of Atlas's card", () => {
  it('finds every part that shows a hidden field: by its field, in a text, or by one made from it', () => {
    const parts = hiddenParts(template({ players: { secret: 'hidden' } }));
    expect(parts.blocks).toEqual(['sec', 'sum']);
    expect(parts.headings).toEqual(['top']);
    expect([...parts.fields].sort()).toEqual(['secret', 'summary']);
  });

  it('hides nothing where nothing is hidden, and never the name', () => {
    const nothing = { blocks: [], headings: [], fields: [] };
    expect(hiddenParts(template())).toEqual(nothing);
    expect(hiddenParts(template({ players: { cargo: 'read', name: 'hidden' } }))).toEqual(nothing);
    expect([hiddenParts(null), hiddenParts('x'), hiddenParts({ players: 3 })]).toEqual([nothing, nothing, nothing]);
  });

  it("knows the numbers a token keeps the value of, under the names Atlas gives them, and who may change them", () => {
    const tracked = trackedFields(template({ players: { crew: 'read' } }));
    expect([...tracked]).toEqual([['crew', { key: 'crew', counts: 'up', access: 'read' }], ['hull_points', { key: 'hullpoints', counts: 'down', access: 'edit' }]]);
    expect(['HP', 'health', 'Hit_Points', 'hit_point', 'stress_field', 'Short rest-2'].map(resourceKey)).toEqual(['hp', 'hp', 'hp', 'hitpoint', 'stressfield', 'shortrest2']);
    expect(trackedFields(undefined).size).toBe(0);
  });

  it("knows the tracks that show one of the token's own resources instead", () => {
    expect([...resourceBlocks(template())]).toEqual(['bar']);
    expect(resourceBlocks(null).size).toBe(0);
  });
});
