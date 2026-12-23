// online-client/cardView.mts
/**
 * Atlas's card of a token's stat block on the player's side (`sheetCards.ts`): its markup kept to what a card is made
 * of, drawn in a shadow root so its styles and the page's never meet. Shared with the Obsidian scene tab.
 */
import { CARD_ATTRIBUTES, CARD_DROPPED, CARD_ELEMENTS, IMAGE_DATA_URL, safeCss, type CardRoll, type SheetCard } from '../packages/atlas-host/src/sheets/sheetCards';
import { PLAY_CSS } from './cardPlay.mts';

/**
 * The name a card's inline styles take through the parser. The page allows no inline styles (`style-src`), and Firefox
 * then keeps not even the text of a `style` attribute; each is set through its element's own `style`, which it allows.
 */
const STYLE = 'data-connect-style';

/** The markup with every tag's `style` attribute under that name; quoted values are left as they are. */
const carryStyles = (html: string): string => html.replace(/<[a-z](?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) => tag
  .replace(/"[^"]*"|'[^']*'|(\s)style(?=\s*=)/gi, (whole, space: string | undefined) => (space === undefined ? whole : `${space}${STYLE}`)));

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

/** What the card's rolls do when clicked: `bind` gets each link and its roll. */
export type CardRollBinder = (link: HTMLElement, index: number, roll: CardRoll) => void;

/**
 * After the card's rules: none of them takes the card out of its box, and the card stands in the drawer without a
 * frame of its own, as the drawer's content rather than a panel inside it.
 */
const GUARD = `
:host { display: block !important; position: relative !important; contain: layout paint !important; overflow: hidden !important; }
.atlas-statblock { border: 0 !important; border-radius: 0 !important; box-shadow: none !important; background: transparent !important; }
.atlas-statblock-body { padding: 0 !important; background: transparent !important; }`;

/** Gives a shadow root its one style sheet; a page without constructed ones gets a `style` element, first in it. */
export function styleRoot(shadow: ShadowRoot, css: string, ...content: Node[]): void {
  const Sheet = (shadow.ownerDocument.defaultView ?? window).CSSStyleSheet;
  if ('replaceSync' in Sheet.prototype) {
    const sheet = new Sheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
    shadow.replaceChildren(...content);
    return;
  }
  const style = shadow.ownerDocument.createElement('style');
  style.textContent = css;
  shadow.replaceChildren(style, ...content);
}

/**
 * Draws `card` in `host`'s shadow root, in the theme of the document it is in: within wrappers standing in for that
 * document's `<html>` and `<body>` (their classes, so `.theme-dark` rules follow the player's Obsidian), the
 * variables its Obsidian or page gives inherited as they are, the GM's values only for the ones it does not give.
 * Nothing of the page's styles reaches in, or the card's out. Returns the innermost wrapper, which holds the card.
 */
export function renderCard(host: HTMLElement, card: SheetCard, bind: CardRollBinder): HTMLElement {
  const doc = host.ownerDocument;
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const html = host.ownerDocument.createElement('div');
  html.setAttribute('data-connect-html', '');
  html.className = doc.documentElement.className;
  const body = host.ownerDocument.createElement('div');
  body.setAttribute('data-connect-body', '');
  body.className = doc.body.className;
  // A page outside Obsidian names no theme: the one it is drawn in.
  if (!/\btheme-(?:dark|light)\b/.test(`${html.className} ${body.className}`)) {
    body.classList.add(doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'theme-dark' : 'theme-light');
  }
  const local = doc.defaultView?.getComputedStyle(doc.body);
  for (const [name, value] of Object.entries(card.variables)) {
    if (!/^--[\w-]+$/.test(name) || local?.getPropertyValue(name).trim()) continue;
    html.style.setProperty(name, safeCss(value));
  }
  body.append(sanitizeCardHtml(card.html, doc));
  html.append(body);
  styleRoot(shadow, `${safeCss(card.css)}\n${GUARD}\n${PLAY_CSS}`, html);
  for (const link of body.querySelectorAll<HTMLElement>('[data-connect-roll]')) {
    const index = Number.parseInt(link.dataset.connectRoll ?? '', 10);
    const roll = card.rolls[index];
    if (roll) bind(link, index, roll);
    else link.removeAttribute('data-connect-roll');
  }
  return body;
}
