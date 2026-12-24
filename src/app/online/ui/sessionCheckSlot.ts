/** Opens the check before a session (`connect/sessionCheckWindow.ts`), for as long as this Atlas can host one; null otherwise. */
export const sessionCheck: { open: (() => void) | null } = { open: null };
