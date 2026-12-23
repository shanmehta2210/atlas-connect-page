/**
 * What an ability's own words say it costs, gives back and rolls, for the buttons beside it on a player's sheet. It reads
 * the set phrases of Daggerheart ("Spend 2 Hope", "mark a Stress", "Once per rest", "Make a Spellcast Roll (13)", "d8+2
 * magic damage using your Proficiency"), so any ability written in them gets its buttons, a homebrew one too, and no
 * rules text is kept here. Only what the player does counts: what a target must mark, or a roll someone else makes, is
 * left to the text. Pure.
 */

/** What a player's sheet counts, as the texts call it. */
export const PRICE_NAMES = ['hope', 'stress', 'armor', 'hp', 'focus', 'favor'] as const;
export type PriceName = (typeof PRICE_NAMES)[number];

export const TRAIT_NAMES = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'] as const;
export type TraitName = (typeof TRAIT_NAMES)[number];

export type UsePeriod = 'rest' | 'long-rest' | 'session' | 'scene';
/** What a number of dice goes by: the hero's Proficiency, spellcasting trait or tier, or how much was just spent. */
export type DiceTimes = 'proficiency' | 'spellcast' | 'tier' | 'spent';

export interface AbilityPrice {
  of: PriceName;
  amount: number;
  /** As many as the player likes, `amount` at most (0: no most). */
  any?: true;
}

/** One button's worth of an ability. */
export interface AbilityUse {
  /** Spent or marked by the player. */
  cost: AbilityPrice[];
  /** Gained or cleared; `dice` where the amount is rolled. */
  gain: Array<{ of: PriceName; amount: number; dice?: string }>;
  /** How often the ability gives this; every button of a paragraph that has it counts towards the same limit. */
  limit?: { times: number; per: UsePeriod };
  /** A duality roll with the trait, or with the hero's spellcasting trait; a reaction roll brings neither Hope nor Fear. */
  roll?: { trait: TraitName | 'spellcast'; difficulty?: number; reaction?: true };
  /** Dice rolled for damage, or for what the text says of them: `times` rolls the die once per point of that. */
  damage?: { dice: string; type?: 'physical' | 'magic'; times?: DiceTimes; other?: true };
  /** The next roll is made with advantage once this is paid. */
  advantage?: true;
  /** Paid in place of the Hope of the next Experience, whose bonus then counts so many times. */
  experience?: number;
}

const NUMBERS: Readonly<Record<string, number>> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const numberOf = (word: string): number => NUMBERS[word.toLowerCase()] ?? Number(word);

const AMOUNT = String.raw`(any number of|(?:\d+|one|two|three) or more|up to (?:\d+|one|two|three|four|five|six)|\d*d\d+|\d+|an?|one|two|three|four|five|six)`;
const THING = String.raw`(Hope|Stress|Armor Slots?|Hit Points?|HP|Focus|Favor)`;
const PRICE = new RegExp(String.raw`\b(spend|mark|gain|clear)\s+${AMOUNT}\s+${THING}\b(?!\s+(?:slots?|Die|Dice|Feature))`, 'gi');
/** The rest of "clear 3 Stress or a Hit Point": one verb for both. */
const PRICE_TOO = new RegExp(String.raw`^\s+(or|and)\s+${AMOUNT}\s+${THING}\b(?!\s+(?:slots?|Die|Dice|Feature))`, 'i');
/** Someone else pays or gets it: "on an ally", "from them", "on 1d4 allies". */
const FOR_OTHERS = /^\s+(?:on|from|for)\s+(?:(?:an?|the|another|that|this|all|any|each|your|one|two|other|willing|\d*d?\d+)\s+)*(?:allies|ally|them|it|him|her|targets?|creatures?|person|others?)\b/i;
const LIMIT = /(?<!instead of |such as |\([^)]*)\b(once|twice|(?:two|three|four|\d+) times) per (short rest|long rest|rest|session|scene)\b/i;
/** The limit counts what a roll led to, not the roll: "Once per rest on a success, you can". */
const ON_RESULT = /^\s+on a (?:success|failure|critical)/i;
const ROLL = /\bmake an? (Spellcast|Agility|Strength|Finesse|Instinct|Presence|Knowledge) (Reaction )?Roll\b(?:\s*\((\d+)\))?/gi;
const REACTION = /\bmake a reaction roll(?:\s*\((\d+)\))? using your (Spellcast|Agility|Strength|Finesse|Instinct|Presence|Knowledge)\b/i;
const DAMAGE = /\b(?:deals?|dealing|takes?|taking|inflicts?)\s+(?:an? (?:extra|additional)\s+)?(\d*d\d+(?:\s*\+\s*\d+)?)\s+(?:(?:extra|additional|direct)\s+)?(?:(physical|magic)\s+)?(?:direct\s+)?damage\b/gi;
const DICE_PER = /\b(a number of|that many|an equal number of)\s+(d\d+)s?\b(?:\s+equal to (?:your\s+)?(?:(Spellcast trait|Proficiency|tier)|(?:the )?(?:number of )?\w+(?: \w+)? (spent|marked)))?/i;
/** "You can mark a Stress instead of spending a Hope. If you do, double your Experience modifier". */
const EXPERIENCE = /\bUtilize an Experience\b.*\binstead of spending a Hope\b.*\b(double|triple) your Experience modifier\b/i;

const THINGS: ReadonlyArray<readonly [RegExp, PriceName]> = [[/^hope$/i, 'hope'], [/^stress$/i, 'stress'], [/^armor/i, 'armor'], [/^h/i, 'hp'], [/^focus$/i, 'focus'], [/^favor$/i, 'favor']];
const thingOf = (word: string): PriceName => THINGS.find(([pattern]) => pattern.test(word))![1];

const FILLER = String.raw`(?:(?:also|each|both|then|immediately|either|instead|only|always)\s+)*`;
/** A phrase that is allowed or demanded ("can", "must", "needs to") is the player's only where "you" stands right before that. */
const ALLOWED = new RegExp(String.raw`(\S+)\s+${FILLER}(?:can|may|must|will|could|(?:need|needs|has|have|able|choose|chooses) to)\s+${FILLER}$`, 'i');
/** Words right before a verb that make it someone else's: "they", "force the target to", "each ally who". */
const OTHERS = new RegExp(String.raw`\b(?:they|them|it|who|that|which|he|she|targets?|adversar(?:y|ies)|creatures?|all(?:y|ies)|attackers?|GM|companion|PCs?|enem(?:y|ies)|players?|someone|anyone|person)\s+${FILLER}(?:to\s+)?${FILLER}$`, 'i');
/** Words that make it something that happened, or might, not something the button does: "when you", "if you", "would". */
const NOT_NOW = /\b(?:(?:when|whenever|if|each time|every time|any time|after|before|until|unless|once|while|as) (?:you|an? \w+) (?:\w+ )?|(?:forced|forces? you|causes? you|makes? you) to|would|without|instead of|don't|can't|cannot|not|never|didn't)\s*$/i;

/** A clause about everyone but the player: "All allies who can hear you each". */
const OTHERS_ALL = /(?:^|[,;]\s+)(?:additionally,? )?(?:all|any|each|your|the)\s+(?:other\s+)?(?:willing\s+)?(?:allies|ally|targets?|adversar(?:y|ies)|creatures?|players?|PCs?)\b[^,;]*$/i;

/** Someone else is made to: "Force the guard to". */
const FORCED = new RegExp(String.raw`\b(?:forc(?:e|es|ing)|caus(?:e|es|ing)|compel(?:s|ling)?)\s+(?!you\b)[^,;:.]*\bto\s+${FILLER}$`, 'i');

/** Whether what stands before a phrase leaves it to the player, to do now. */
function isPlayers(before: string): boolean {
  if (NOT_NOW.test(before) || OTHERS_ALL.test(before) || FORCED.test(before)) return false;
  const allowed = ALLOWED.exec(before);
  if (!allowed) return !OTHERS.test(before);
  if (/^\W*you$/i.test(allowed[1]!)) return true;
  // "You are resistant to it, and can mark 2 Stress to": still you. What "must" be done after "and" is a target's.
  return /^(?:and|or)$/i.test(allowed[1]!) && /\b(?:can|may)\s+\S*\s*$/i.test(before) && /^you\b(?!.*\b(?:they|targets?|adversar|creatures?|all(?:y|ies))\b)/i.test(before);
}

interface Phrase { kind: 'cost' | 'gain'; of: PriceName; amount: number; any?: true; dice?: string; start: number; end: number }

function phrasesOf(sentence: string): Phrase[] {
  const found: Phrase[] = [];
  for (const match of sentence.matchAll(PRICE)) {
    const [whole, verb = '', amount = '', thing = ''] = match;
    const start = match.index;
    if (!isPlayers(sentence.slice(0, start))) continue;
    const kind = /^(?:spend|mark)$/i.test(verb) ? 'cost' as const : 'gain' as const;
    let end = start + whole.length;
    const phrases = [{ kind, of: thingOf(thing), ...amountOf(amount), start, end }];
    for (let too = PRICE_TOO.exec(sentence.slice(end)); too; too = PRICE_TOO.exec(sentence.slice(end))) {
      phrases.push({ kind, of: thingOf(too[3]!), ...amountOf(too[2]!), start: end + too[0].length, end: end + too[0].length });
      end += too[0].length;
    }
    if (!FOR_OTHERS.test(sentence.slice(end))) found.push(...phrases);
  }
  return found;
}

function amountOf(written: string): { amount: number; any?: true; dice?: string } {
  if (/^any| or more$/i.test(written)) return { amount: 0, any: true };
  if (/^up to/i.test(written)) return { amount: numberOf(written.slice(6)), any: true };
  if (/\dd|^d/i.test(written)) return { amount: 0, dice: written.replace(/^d/i, '1d') };
  return { amount: numberOf(written) };
}

/** Sentences of a paragraph; a dice formula or "(13)." does not end one. */
export function sentencesOf(text: string): string[] {
  return text.replace(/[’‘]/g, "'").split(/(?<=[.!?])\s+(?=[A-Z"'(•])/).map((sentence) => sentence.trim()).filter(Boolean);
}

const typeOf = (text: string): { type?: 'physical' | 'magic' } => {
  const found = /\b(physical|magic)\b/i.exec(text)?.[1]?.toLowerCase();
  return found ? { type: found as 'physical' | 'magic' } : {};
};

/** The buttons one paragraph of an ability has, in the order its text has them. */
export function abilityUses(text: string): AbilityUse[] {
  const uses: AbilityUse[] = [];
  /** The paragraph's limit until something it counts is found; `after` is the button it stood before. */
  let open: { limit: NonNullable<AbilityUse['limit']>; after: number } | null = null;
  const paid = (use: AbilityUse): boolean => use.cost.length > 0 || use.gain.length > 0;
  const doubled = EXPERIENCE.exec(text.replace(/\s+/g, ' '));
  for (const sentence of sentencesOf(text)) {
    const first = uses.length;
    const written = LIMIT.exec(sentence);
    let limit: AbilityUse['limit'];
    if (written) {
      const [, often = '', per = ''] = written;
      const times = /^once$/i.test(often) ? 1 : /^twice$/i.test(often) ? 2 : numberOf(often.split(' ')[0]!);
      limit = { times, per: /long/i.test(per) ? 'long-rest' : /rest/i.test(per) ? 'rest' : (per.toLowerCase() as UsePeriod) };
    }
    // What is paid, and what it gives where the same sentence says so; "or" between two of them makes two buttons.
    const phrases = phrasesOf(sentence);
    const groups: Phrase[][] = [];
    for (const phrase of phrases) {
      const last = groups.at(-1);
      const before = last?.at(-1);
      if (last && before && !/\bor\b/i.test(sentence.slice(before.end, Math.max(before.end, phrase.start)))) last.push(phrase);
      else groups.push([phrase]);
    }
    const advantage = /\b(?:gain|have|with|roll with|get) advantage\b/i.test(sentence) && !/\badvantage\b[^.]*\bagainst you\b/i.test(sentence);
    for (const group of groups) {
      const cost = group.filter((phrase) => phrase.kind === 'cost').map(({ of, amount, any }) => ({ of, amount, ...(any ? { any } : {}) }));
      const gain = group.filter((phrase) => phrase.kind === 'gain').map(({ of, amount, dice }) => ({ of, amount, ...(dice ? { dice } : {}) }));
      uses.push({ cost, gain, ...(advantage && cost.length > 0 ? { advantage: true as const } : {}) });
    }
    for (const match of sentence.matchAll(ROLL)) {
      if (!isPlayers(sentence.slice(0, match.index))) continue;
      const trait = match[1]!.toLowerCase() as TraitName | 'spellcast';
      if (uses.some((use) => use.roll?.trait === trait)) continue;
      uses.push({ cost: [], gain: [], roll: { trait, ...(match[3] ? { difficulty: Number(match[3]) } : {}), ...(match[2] ? { reaction: true as const } : {}) } });
    }
    const reaction = REACTION.exec(sentence);
    if (reaction && isPlayers(sentence.slice(0, reaction.index))) {
      uses.push({ cost: [], gain: [], roll: { trait: reaction[2]!.toLowerCase() as TraitName | 'spellcast', ...(reaction[1] ? { difficulty: Number(reaction[1]) } : {}), reaction: true } });
    }
    for (const match of sentence.matchAll(DAMAGE)) {
      const dice = match[1]!.replace(/\s+/g, '').replace(/^d/i, '1d');
      const by = /\busing your (Proficiency|Spellcast trait)\b/i.exec(sentence.slice(match.index));
      if (uses.some((use) => use.damage?.dice === dice)) continue;
      uses.push({ cost: [], gain: [], damage: { dice, ...typeOf(match[2] ?? ''), ...(by ? { times: /^p/i.test(by[1]!) ? 'proficiency' as const : 'spellcast' as const } : {}) } });
    }
    const counted = DICE_PER.exec(sentence);
    if (counted) {
      const damage = { dice: `1${counted[2]!.toLowerCase()}`, ...typeOf(sentence), ...(/\bdamage\b/i.test(sentence) ? {} : { other: true as const }) };
      const by = counted[3]?.toLowerCase();
      // "Roll a number of d6s equal to the Hope spent": the dice go with the button that spends it.
      const payer = uses.find((use) => use.cost.some((price) => price.any));
      if (by) uses.push({ cost: [], gain: [], damage: { ...damage, times: by.startsWith('s') ? 'spellcast' : (by as 'proficiency' | 'tier') } });
      else if (payer && !payer.damage && (counted[4] || !/^a number/i.test(counted[1]!))) payer.damage = { ...damage, times: 'spent' };
    }
    // The limit counts what its own sentence pays or gains, else what that rolls, else what is paid or gained next.
    const own = uses.slice(first);
    if (limit && written) {
      const counts = own.some(paid) ? own.filter(paid) : own.slice(0, 1);
      if (counts.length > 0) for (const use of counts) use.limit = limit;
      else if (ON_RESULT.test(sentence.slice(written.index + written[0].length))) uses.push({ cost: [], gain: [], limit });
      else open ??= { limit, after: uses.length };
    } else if (open && own.some(paid)) {
      for (const use of own.filter(paid)) use.limit = open.limit;
      open = null;
    }
  }
  // Nothing it counts was found: a button of its own, where the text says it.
  if (open) uses.splice(open.after, 0, { cost: [], gain: [], limit: open.limit });
  if (doubled) for (const use of uses) if (use.cost.length > 0 && use.gain.length === 0) use.experience = /^double$/i.test(doubled[1]!) ? 2 : 3;
  return uses;
}
