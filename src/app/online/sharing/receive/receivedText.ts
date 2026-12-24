/**
 * A received note's text before anything is asked or written: without the properties that would act here. `atlas-share`
 * would offer the note on as the receiver's own, and Excalidraw runs a script a property names. Only plainly written
 * properties stay, so no other spelling (quotes, escapes, a mapping in braces) brings one of them back.
 */
import { splitFrontmatter } from '../model/frontmatterFilter';

const PLAIN_KEY = /^([\p{L}\p{N}_][\p{L}\p{N}_ .-]*):(?:\s|$)/u;
const ACTS = /^(?:atlas-share|excalidraw-.*)$/i;

export function receivedText(received: string): string {
  // A lone carriage return ends a line for the reader, but not for what looks through the lines.
  const text = received.replace(/\r(?!\n)/g, '\n');
  const { frontmatter, body } = splitFrontmatter(text);
  if (!frontmatter) return text;
  let keeping = false;
  const kept = frontmatter.filter((line) => {
    if (line.trim() === '' || line.startsWith('#')) return true;
    if (/^\S/.test(line) && !/^-(?:\s|$)/.test(line)) {
      const key = PLAIN_KEY.exec(line)?.[1];
      keeping = key !== undefined && !ACTS.test(key.trim());
    }
    return keeping;
  });
  if (kept.length === frontmatter.length) return text;
  return kept.some((line) => line.trim() !== '') ? ['---', ...kept, '---', body].join('\n') : body;
}
