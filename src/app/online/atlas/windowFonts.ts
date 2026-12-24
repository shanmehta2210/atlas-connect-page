/** The fonts this window's style sheets carry in themselves (`@font-face` with a data address), as Atlas's do. */
import type { FontFaceFile } from '../tools/textFonts';

const DATA = /url\(\s*["']?data:[^;,]*;base64,([A-Za-z\d+/=]+)["']?\s*\)/;
const bare = (value: string): string => value.trim().replace(/^(['"])(.*)\1$/, '$2');

export function windowFonts(doc: Pick<Document, 'styleSheets'>, family: string): FontFaceFile[] {
  const faces: FontFaceFile[] = [];
  for (const sheet of doc.styleSheets) {
    let rules: CSSRuleList;
    // A sheet from elsewhere does not let itself be read.
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules) {
      const { style } = rule as Partial<CSSFontFaceRule>;
      // Its style sheet name only: `@font-face` is the one rule with a `src`.
      if (!style || bare(style.getPropertyValue('font-family')) !== family) continue;
      const data = DATA.exec(style.getPropertyValue('src'))?.[1];
      if (!data) continue;
      const [weight, slant] = [style.getPropertyValue('font-weight').trim(), style.getPropertyValue('font-style').trim()];
      faces.push({ family, data, ...(weight ? { weight } : {}), ...(slant ? { style: slant } : {}) });
    }
  }
  return faces;
}
