/** As main keeps it. */
export const MAX_OTHERS_NAME = 40;
const SHORT = 13;

/** The name inside the Rename button, which has no room for a long one. */
export function shortName(name: string): string {
  const letters = Array.from(name);
  return letters.length > SHORT + 1 ? `${letters.slice(0, SHORT).join("").trimEnd()}…` : name;
}

/** What to save for a typed name: "" restores the word "Others", also in another app language later. Null when nothing changes. */
export function nameToSave(typed: string, saved: string | undefined, others: string): string | null {
  const name = typed.replaceAll(/\s+/g, " ").trim();
  const next = name === others ? "" : name;
  return next === (saved ?? "") ? null : next;
}
