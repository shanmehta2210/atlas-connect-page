// online-client/cardView.mts
/**
 * Atlas's card of a token's stat block on the player's side (`sheetCards.ts`): its markup kept to what a card is made
 * of, drawn in a shadow root so its styles and the page's never meet. Shared with the Obsidian scene tab.
 */
import { sanitizeCardHtml } from '../packages/atlas-host/src/sheets/cardMarkup';
import { safeCss, type CardRoll, type SheetCard } from '../packages/atlas-host/src/sheets/sheetCards';
import { PLAY_CSS } from './cardPlay.mts';

/** What the card's rolls do when clicked: `bind` gets each link and its roll. */
export type CardRollBinder = (link: HTMLElement, index: number, roll: CardRoll) => void;

/**
 * After the card's rules: none of them takes the card out of its box, and the card stands in the drawer without a
 * frame of its own, as the drawer's content rather than a panel inside it.
 */
const GUARD = `
:host { display: block !important; position: relative !important; contain: layout paint !important; overflow: clip !important; }
.atlas-statblock { overflow: visible !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; background: transparent !important; }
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

/** The cards already drawn in `doc`, when its page turns light or dark. */
export function retheme(doc: Document, dark: boolean): void {
  for (const host of doc.querySelectorAll('.sheet-card')) {
    const body = host.shadowRoot?.querySelector('[data-connect-body]');
    body?.classList.toggle('theme-dark', dark);
    body?.classList.toggle('theme-light', !dark);
  }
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
