/**
 * Which build of Connect a player page is: written in its `index.html` (`<meta name="connect-build">`), so the GM's
 * Connect can tell whether the page its players open is the one made with it. Raised with every change that is published.
 */
export const CONNECT_BUILD = '2026-12-25.3';

const META = /<meta\s+name="connect-build"\s+content="([^"]{1,60})"/i;

/** The build a page says it is, by its HTML; null for a page from before there was such a line, or another page altogether. */
export const buildOfPage = (html: string): string | null => META.exec(html)?.[1] ?? null;
