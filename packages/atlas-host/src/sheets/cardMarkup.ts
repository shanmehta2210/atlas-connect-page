/**
 * A card's markup kept to what a card is made of (`sheetCards.ts`), on both ends: the GM's side sends nothing else, so
 * no note's path or address goes out in an attribute nobody draws, and the player's side draws nothing else.
 */
import { CARD_ATTRIBUTES, CARD_DROPPED, CARD_ELEMENTS, IMAGE_DATA_URL, safeCss } from './sheetCards';

/**
 * The name a card's inline styles take through the parser. The page allows no inline styles (`style-src`), and Firefox
 * then keeps not even the text of a `style` attribute; each is set through its element's own `style`, which it allows.
 */
const STYLE = 'data-connect-style';

/** The markup with every tag's `style` attribute under that name; quoted values are left as they are. */
const carryStyles = (html: string): string => html.replace(/<[a-z](?:[^<>"']|"[^"]*"|'[^']*')*>/gi, (tag) => tag
  .replace(/"[^"]*"|'[^']*'|(\s)style(?=\s*=)/gi, (whole, space: string | undefined) => (space === undefined ? whole : `${space}${STYLE}`)));

/** The marks of a card its styles and a player's page go by; what else Atlas, Obsidian or a plugin noted on it stays with the GM. */
const SENT_DATA = /^data-(?:connect-[a-z-]+|block|block-id|prop|type|look|align|level|layout|state|variant|item-index|metric-index|table-row|table-col|sb-tab-for|formula)$/;

/** A card's markup as the GM's side sends it: only what a player's page would keep of it, with no other mark of its data. */
export function sentCardHtml(html: string, doc: Document): string {
  const box = doc.createElement('div');
  box.append(sanitizeCardHtml(html, doc));
  for (const element of box.querySelectorAll('*')) {
    for (const { name } of [...element.attributes]) if (name.startsWith('data-') && !SENT_DATA.test(name)) element.removeAttribute(name);
  }
  return box.innerHTML;
}

/** `html` as a fragment of `doc` holding only what a card may hold. */
export function sanitizeCardHtml(html: string, doc: Document): DocumentFragment {
  // Parsed in a document of its own, which runs nothing and loads nothing, then cleaned before it is adopted.
  const parsed = new DOMParser().parseFromString(`<!doctype html><body>${carryStyles(html)}`, 'text/html');
  const clean = (parent: Node): void => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE) continue;
      if (node.nodeType !== Node.ELEMENT_NODE) {
        node.remove();
        continue;
      }
      const element = node as Element;
      const tag = element.localName.toLowerCase();
      if (CARD_DROPPED.has(tag)) {
        element.remove();
        continue;
      }
      if (!CARD_ELEMENTS.has(tag)) {
        clean(element);
        element.replaceWith(...element.childNodes);
        continue;
      }
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase();
        const kept = name.startsWith('data-') || name.startsWith('aria-') || (CARD_ATTRIBUTES.has(name) && keepValue(tag, name, attribute.value));
        if (!kept) element.removeAttribute(attribute.name);
      }
      clean(element);
    }
  };
  clean(parsed.body);
  const fragment = doc.createDocumentFragment();
  // Listed first: a node adopted leaves the list it is read from.
  fragment.append(...[...parsed.body.childNodes].map((node) => doc.adoptNode(node)));
  for (const element of fragment.querySelectorAll<HTMLElement>(`[${STYLE}], [style]`)) {
    const written = element.getAttribute(STYLE) ?? element.getAttribute('style') ?? '';
    element.removeAttribute(STYLE);
    element.removeAttribute('style');
    element.style.cssText = safeCss(written);
  }
  return fragment;
}

function keepValue(tag: string, name: string, value: string): boolean {
  if (name === 'src') return tag === 'img' && IMAGE_DATA_URL.test(value.trim());
  // An svg `use` may point at a symbol of the card only.
  if (tag === 'use') return false;
  return !/javascript:|vbscript:|data:text/i.test(value);
}
