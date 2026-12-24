/**
 * What an ability's own words say about the numbers on dice, for the buttons beside it (`abilityText.ts`): which roll
 * they look at ("When you roll that number on a Duality Die"), what a die rolled for them brings ("On a result of 1, you
 * must mark a Stress"), what is rolled again, how a weapon's damage dice behave ("When you roll the maximum value on a
 * damage die, roll an additional damage die"), and the number a hero keeps beside one ("Choose a number between 1 and
 * 12"). Set phrases, no names: a homebrew ability written so works alike. Pure.
 */
import type { TraitName } from './abilityText';

/** The roll of the player's own an ability looks at. */
export interface RollTrigger {
  /** A roll of the Duality Dice, one that is an attack, a damage roll, or one an Experience was added to. */
  after: 'duality' | 'attack' | 'damage' | 'experience';
  came?: 'hope' | 'fear' | 'critical';
  /** The die that shows `shows`: a number, or the one the hero keeps beside the ability. */
  die?: 'hope' | 'fear' | 'either';
  shows?: number | 'kept';
  /** Only the table knows whether it was one. */
  only?: 'success' | 'failure';
  trait?: TraitName | 'spellcast';
  melee?: true;
  /** Only while the hero has no Hope left. */
  noHope?: true;
}

/** Dice of the last roll rolled again, or Hope and Fear changing places. `damage`: those the player picks. */
export interface DiceAgain {
  of: 'hope' | 'fear' | 'either' | 'duality' | 'all' | 'damage' | 'swap';
  advantage?: true;
}

/** How damage dice behave, where a weapon or an ability changes it. */
export interface DamageRules {
  /** A die on its highest face brings another one: once, or as long as they show it. */
  more?: 'once' | 'again';
  /** What a 1 counts as: a number, or the die's highest face. */
  ones?: number | 'most';
  /** So many dice more, and as many of the lowest left out. */
  extra?: number;
  /** Dice up to this number are rolled again, once. */
  again?: number;
  /** Dice that show the same count double. */
  pairs?: 'double';
  /** What a die on its highest face, or on this one, does to the target. */
  tells?: { shows: number | 'most'; text: string };
}

/** What the hero's next damage roll gets once an ability is paid for: the last roll's Fear Die added, dice of another size. */
export interface NextDamage {
  fear?: true;
  die?: number;
}

/** A number a hero keeps beside an ability: one they choose, the size of a die of theirs, or a count of what lies on a card. */
export interface AbilityKeep {
  as: 'number' | 'die' | 'count' | 'switch';
  label: string;
  least: number;
  most: number;
  /** What it is until the player says otherwise; without it they choose first. */
  start?: number;
  /** What a switch does to the hero's damage while it is on. */
  rules?: DamageRules;
}

/** The sizes a die steps through. */
export const DIE_SIZES = [4, 6, 8, 10, 12, 20] as const;

const TRAITS = 'Agility|Strength|Finesse|Instinct|Presence|Knowledge|Spellcast';
const traitIn = (words: string): Pick<RollTrigger, 'trait'> => {
  const found = new RegExp(String.raw`\b(${TRAITS})\b`, 'i').exec(words)?.[1]?.toLowerCase();
  return found ? { trait: found as TraitName | 'spellcast' } : {};
};
const meleeIn = (words: string): Pick<RollTrigger, 'melee'> => (/\bmelee\b/i.test(words) ? { melee: true } : {});
const rollKind = (words: string): 'attack' | 'duality' => (/\battack/i.test(words) ? 'attack' : 'duality');
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const WHEN = String.raw`\bwhen(?:ever)? you `;
const clause = (source: string): RegExp => new RegExp(source, 'gi');
type Clause = readonly [pattern: RegExp, trigger: (match: RegExpExecArray) => RollTrigger];

const CLAUSES: readonly Clause[] = [
  [clause(String.raw`${WHEN}roll (?:that|this|your(?: chosen)?|the chosen) number on (?:an?|any|either|one)(?: of your)? Duality Di(?:e|ce)\b`), () => ({ after: 'duality', die: 'either', shows: 'kept' })],
  [clause(String.raw`${WHEN}roll an? (\d+) on (?:your|an?|the|either) (Hope|Fear|Duality) Die\b`), ([, shows, die = '']) => ({
    after: 'duality', die: /^duality$/i.test(die) ? 'either' : die.toLowerCase() as 'hope' | 'fear', shows: Number(shows),
  })],
  [clause(String.raw`${WHEN}critically succeed on (?:an?|your|any) ((?:[\w'-]+ )*?(?:attack|roll))\b`), ([, what = '']) => ({ after: rollKind(what), came: 'critical', ...traitIn(what), ...meleeIn(what) })],
  [clause(String.raw`${WHEN}(?:(fail|succeed)(?: on)? )?(?:roll )?(?:an? )?((?:[\w'-]+ )*?)with (Hope|Fear)\b`), ([, how, what = '', came = '']) => ({
    after: rollKind(what), came: came.toLowerCase() as 'hope' | 'fear', ...(how ? { only: /^f/i.test(how) ? 'failure' as const : 'success' as const } : {}), ...traitIn(what), ...meleeIn(what),
  })],
  [clause(String.raw`\bthe GM would gain a Fear\b`), () => ({ after: 'duality', came: 'fear' })],
  [clause(String.raw`\bafter (?:you )?roll(?:ing)? (?:your )?damage\b([^,.]*)|${WHEN}roll (?:your )?damage(?: dice)?\b([^,.]*)`), ([, a = '', b = '']) => ({ after: 'damage', ...meleeIn(a + b) })],
  [clause(String.raw`\bon a successful ((?:[\w'-]+ )*?)attack\b|${WHEN}(?:make a successful|succeed on an?) ((?:[\w'-]+ )*?)attack\b`), ([, a = '', b = '']) => ({ after: 'attack', only: 'success', ...meleeIn(a + b) })],
  [clause(String.raw`(?:\bafter you |${WHEN})make an? ((?:[\w'-]+ )*?)attack\b(?! roll)`), ([, what = '']) => ({ after: 'attack', ...meleeIn(what) })],
  [clause(String.raw`${WHEN}make an? (${TRAITS}) Roll\b`), ([, trait = '']) => ({ after: 'duality', ...traitIn(trait) })],
  [clause(String.raw`${WHEN}(?:use|utilize) (?:an|one of your) Experiences?\b`), () => ({ after: 'experience' })],
  [clause(String.raw`${WHEN}fail an? ((?:[\w'-]+ )*?(?:attack|roll))\b([^,.]*\bExperiences?\b)?`), ([, what = '', experience]) => ({ after: experience ? 'experience' : rollKind(what), only: 'failure', ...traitIn(what) })],
  [clause(String.raw`\bafter you (?:or [^,.]*? )?makes? an? (?:action )?roll\b`), () => ({ after: 'duality' })],
];

/** The roll the words before `at` look at: the last of them that does, whole ("rolling damage on a successful attack" is about the damage). */
export function triggerIn(sentence: string, at: number): RollTrigger | undefined {
  const before = sentence.slice(0, at);
  const found = CLAUSES.flatMap(([pattern, trigger]) => [...before.matchAll(pattern)].map((match) => ({ from: match.index, to: match.index + match[0].length, trigger: trigger(match) })));
  const last = found.filter((one) => !found.some((other) => other !== one && other.from < one.from && other.to >= one.to)).sort((a, b) => a.from - b.from).at(-1);
  if (!last) return undefined;
  return /\bwhen you have (?:0|no) Hope\b/i.test(before) ? { ...last.trigger, noHope: true } : last.trigger;
}

// ── A die rolled for an ability, and what its numbers bring ──────────────

/** "Roll a d6", not "roll a d20 as your Hope Die"; and "add a d4 to the damage roll". */
const DIE_ROLLED = /\broll an? (d\d+)\b(?!\s+(?:as (?:your|an?)\b|(?:dis)?advantage|instead))/i;
const DIE_ADDED = /\badd an? (d\d+) to (?:the|your) damage roll\b/i;
/** "Roll a d6 and clear a number of Hit Points equal to the result". */
const DIE_GAINED = /\broll an? (d\d+) and (?:gain|clear) a number of (Hope|Stress|Armor Slots|Hit Points|Focus|Favor) equal to the result\b/i;

export type DieIn = { at: number; dice: string } & ({ kind: 'roll' } | { kind: 'damage' } | { kind: 'gain'; of: string });

export function dieIn(sentence: string): DieIn | null {
  const gained = DIE_GAINED.exec(sentence);
  if (gained) return { kind: 'gain', at: gained.index, dice: `1${gained[1]!.toLowerCase()}`, of: gained[2]! };
  const added = DIE_ADDED.exec(sentence);
  if (added) return { kind: 'damage', at: added.index, dice: `1${added[1]!.toLowerCase()}` };
  const rolled = DIE_ROLLED.exec(sentence);
  return rolled ? { kind: 'roll', at: rolled.index, dice: `1${rolled[1]!.toLowerCase()}` } : null;
}

/** The numbers a sentence speaks of, and what it says of them. */
export interface ResultIn {
  least: number;
  most: number;
  /** Counts once for each die that shows it; `every`: only when all of them do. */
  each?: true;
  every?: true;
  rest: string;
}

const BOUND = String.raw`(\d+)(?:\s*[–-]\s*(\d+))?(?:\s+or\s+(higher|more|better|lower|less))?`;
const RESULTS: ReadonlyArray<readonly [RegExp, Pick<ResultIn, 'each' | 'every'>]> = [
  [new RegExp(String.raw`\bon a (?:result of (?:an? )?)?${BOUND},\s*(.+)$`, 'i'), {}],
  [new RegExp(String.raw`\bfor each result of (?:an? )?${BOUND},\s*(.+)$`, 'i'), { each: true }],
  [new RegExp(String.raw`\bif all (?:of )?(?:the |your )?results are ${BOUND},\s*(.+)$`, 'i'), { every: true }],
  [new RegExp(String.raw`\bif (?:any|one|it|the [\w' ]+?)(?: of them)? (?:rolls?|rolled|is|shows?|lands? on)(?: an?)? ${BOUND},\s*(.+)$`, 'i'), {}],
];
/** Longest a die has faces: what "or higher" ends with. */
const MOST_FACE = 1000;

export function resultIn(sentence: string): ResultIn | null {
  for (const [pattern, how] of RESULTS) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const [, from = '', to, open, rest = ''] = match;
    const least = open && /^(?:l)/i.test(open) ? 1 : Number(from);
    const most = to ? Number(to) : open ? (/^l/i.test(open) ? Number(from) : MOST_FACE) : Number(from);
    return { least, most, ...how, rest: capital(rest.trim()) };
  }
  return null;
}

/** Rolled on "until the result of your latest roll is lower than the roll that preceded it". */
export const rollsOn = (sentence: string): boolean => /\buntil [^.]*\b(?:latest|last|new) (?:roll|result)\b[^.]*\b(?:lower|less) than\b[^.]*\b(?:preced\w+|previous|before)\b/i.test(sentence);

// ── The last roll, changed ───────────────────────────────────────────────

const AGAIN: ReadonlyArray<readonly [RegExp, DiceAgain | null]> = [
  [/\breroll (?:either )?(?:your|the) Hope or Fear Die\b/i, { of: 'either' }],
  [/\breroll (?:your|the) Hope Die\b/i, { of: 'hope' }],
  [/\breroll (?:your|the) Fear Die\b/i, { of: 'fear' }],
  [/\breroll (?:your|the) (?:Duality Dice|attack)\b/i, { of: 'duality' }],
  [/\breroll any number of your damage dice\b/i, { of: 'damage' }],
  [/\b(?:swap|switch) the results of (?:your|the) (?:Hope and Fear|Duality) Dice\b/i, { of: 'swap' }],
  [/\breroll with advantage\b/i, { of: 'all', advantage: true }],
  // The die the sentence just named.
  [/\breroll it\b/i, null],
  [/\breroll(?=\s*(?:[.,;]|$))/i, { of: 'all' }],
];

/** What of the last roll a sentence changes, and where it says so. */
export function againIn(sentence: string): { again: DiceAgain; at: number } | null {
  for (const [pattern, again] of AGAIN) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    if (again) return { again, at: match.index };
    const die = triggerIn(sentence, match.index)?.die;
    return die ? { again: { of: die === 'either' ? 'either' : die }, at: match.index } : null;
  }
  return null;
}

/** What the next damage roll gets: "add the result of your Fear Die to your damage roll", "use a d20 as your damage die". */
export function nextDamageIn(sentence: string): NextDamage | null {
  const die = /\buse a d(\d+) as your damage di(?:e|ce)\b/i.exec(sentence)?.[1];
  if (die) return { die: Number(die) };
  return /\badd the result of your Fear Die to (?:your|the) damage\b|\b(?:extra|additional) damage equal to the result of your Fear Die\b/i.test(sentence) ? { fear: true } : null;
}

/** Whether what it does takes back the Fear a roll gave the GM; and whether that makes it a roll with Hope. */
export function calmsIn(sentence: string): 'fear' | 'hope' | null {
  if (/\binto a roll with Hope\b/i.test(sentence)) return 'hope';
  return /\bprevent the GM from gaining a Fear\b|\bGM would gain a Fear, you can [^.]*\binstead\b/i.test(sentence) ? 'fear' : null;
}

// ── Damage dice ──────────────────────────────────────────────────────────

const ON_MOST = String.raw`\bwhen you roll (?:the (?:maximum|highest) (?:value|result)|an? (\d+)) on (?:a|any|one) (?:of your )?damage di(?:e|ce),?\s*`;

/** How a weapon's feature, or an ability, makes damage dice behave; null where its words say nothing of them. */
export function damageRulesIn(text: string): DamageRules | null {
  const rules: DamageRules = {};
  const said = text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
  if (new RegExp(`${ON_MOST}roll an (?:additional|extra) damage die`, 'i').test(said)) rules.more = /\btrigger (?:repeatedly|again)\b/i.test(said) ? 'again' : 'once';
  const ones = /\bwhen you roll a 1 on (?:a|any) damage die, (?:it deals (\d+) damage instead|you can treat it as the (?:highest|maximum) value)/i.exec(said);
  if (ones) rules.ones = ones[1] ? Number(ones[1]) : 'most';
  if (/\broll an (?:additional|extra) damage die and (?:discard|drop) the lowest\b/i.test(said)) rules.extra = 1;
  const again = /\breroll any 1s( or 2s)?\b/i.exec(said);
  if (again && /\bwhen you roll (?:your )?damage(?: dice)?\b/i.test(said)) rules.again = again[1] ? 2 : 1;
  if (/\bif any of the die results match, double the value of each matching die\b/i.test(said)) rules.pairs = 'double';
  const target = new RegExp(`${ON_MOST}(the target [^.]*)`, 'i').exec(said);
  if (target) rules.tells = { shows: target[1] ? Number(target[1]) : 'most', text: capital(`${target[2]!.trim()}.`) };
  return Object.keys(rules).length > 0 ? rules : null;
}

// ── What is kept beside an ability ───────────────────────────────────────

/** The die or dice an ability has of its own: "Combo Die", "Slayer Dice". */
const ownDie = (text: string): string | undefined => [...text.matchAll(/\b((?:[A-Z][\w'-]+ ){1,2}Di(?:e|ce))\b/g)].map(([, name]) => name!.replace(/^(?:The|Your|A|An) /, ''))
  .find((name) => !/^(?:Hope|Fear|Duality|Damage)\b/i.test(name));
const MOST_TOKENS = 99;

/** The number a hero keeps beside an ability; `text` is all of it, its paragraphs one after the other. */
export function keepIn(text: string): AbilityKeep | null {
  const said = text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
  const chosen = /\bchoose an? (?:whole )?number (?:between|from) (\d+) (?:and|to|through) (\d+)\b/i.exec(said);
  if (chosen && Number(chosen[1]) < Number(chosen[2])) return { as: 'number', label: 'Your number', least: Number(chosen[1]), most: Number(chosen[2]) };
  const size = /\byour ((?:[A-Z][\w'-]+ )+Die) (?:starts|begins) (?:as|at) an? d(\d+)\b/.exec(said) ?? (rollsOn(said) ? ['', ownDie(said) ?? 'Die', '4'] as const : null);
  if (size && (DIE_SIZES as readonly number[]).includes(Number(size[2]))) return { as: 'die', label: size[1], least: DIE_SIZES[0], most: DIE_SIZES.at(-1)!, start: Number(size[2]) };
  // A die that lies on the card and counts up by one: 0 while none does.
  const counting = /\bplace an? d(\d+) on (?:this|the) card with the 1 value facing up\b/i.exec(said) ?? (/\bstarting with the 1 value facing up\b/i.test(said) ? /\bDie is a d(\d+)\b/i.exec(said) : null);
  if (counting) return { as: 'count', label: ownDie(said) ?? 'Die', least: 0, most: Math.max(Number(counting[1]), ...[...said.matchAll(/\bincreases to a d(\d+)\b/gi)].map(([, sides]) => Number(sides))), start: 0 };
  if (/\bplace an? d\d+ on (?:this|the) card\b/i.test(said)) return { as: 'count', label: ownDie(said) ?? 'Dice', least: 0, most: MOST_TOKENS, start: 0 };
  if (/\btokens?\b/i.test(said) && /\b(?:place|put|store|add)\b[^.]*\bon (?:this|the) card\b/i.test(said)) return { as: 'count', label: 'Tokens', least: 0, most: MOST_TOKENS, start: 0 };
  return null;
}

/** An ability that changes the hero's damage dice, as a switch: what it may always do is on, a stance or a stone is not. */
export function switchIn(text: string): AbilityKeep | null {
  const rules = damageRulesIn(text);
  return rules ? { as: 'switch', label: 'On your damage', least: 0, most: 1, start: rules.again ? 1 : 0, rules } : null;
}
