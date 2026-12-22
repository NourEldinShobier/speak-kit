export const recordButton = () => document.querySelector<HTMLElement>("[data-record-meeting]");

/** Focuses an element once the closing dialog has let go of focus, so a keyboard user does not land on <body>. */
export function focusLater(find: () => HTMLElement | null | undefined): void {
  setTimeout(() => find()?.focus(), 50);
}
