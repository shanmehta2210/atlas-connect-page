/**
 * What the words of a thing that is used up say it does, beside what `abilityText.ts` finds in them: a bonus that holds
 * for the next roll or until a rest ("You gain a +1 bonus to your next Instinct Roll", "add a d6 to your next damage
 * roll"). Pure.
 */
import { TRAIT_NAMES, writtenDice, type TraitName } from './abilityText';

/** A bonus a hero has for a while. */
export interface Boon {
  /** What it goes to: rolls with a trait, or a weapon's damage. */
  to: TraitName | 'damage';
  value?: number;
  /** A die that is rolled along. */
  die?: string;
  until: 'roll' | 'rest';
}

const TRAITS = TRAIT_NAMES.join('|');
const NEXT_ROLL = new RegExp(String.raw`([+\u2212-]\d{1,2})\s+(?:bonus|penalty)\s+to\s+your\s+next\s+(${TRAITS})\s+roll\b`, 'gi');
const WHILE = new RegExp(String.raw`([+\u2212-]\d{1,2})\s+(?:bonus|penalty)\s+to\s+(?:your\s+)?(${TRAITS})\b(?!\s+roll)`, 'gi');
const NEXT_DAMAGE = /\badd\s+an?\s+(\d?d\d{1,2})\s+to\s+your\s+next\s+damage\s+roll\b/gi;

export function boonsIn(text: string): Boon[] {
  const words = text.replace(/\s+/g, ' ');
  const number = (written: string): number => Number(written.replace('\u2212', '-'));
  const trait = (word: string): TraitName => word.toLowerCase() as TraitName;
  return [
    ...[...words.matchAll(NEXT_ROLL)].map((match): Boon => ({ to: trait(match[2]!), value: number(match[1]!), until: 'roll' })),
    ...(/\buntil\b[^.]*\bnext (?:short |long )?rest\b/i.test(words) ? [...words.matchAll(WHILE)].map((match): Boon => ({ to: trait(match[2]!), value: number(match[1]!), until: 'rest' })) : []),
    ...[...words.matchAll(NEXT_DAMAGE)].map((match): Boon => ({ to: 'damage', die: writtenDice(match[1]!), until: 'roll' })),
  ];
}
