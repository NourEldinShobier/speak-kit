/**
 * On quit, holds the exit until the newest dictation is saved to the history (`Dictation.flush`), for at most `limitMs`.
 * Returns true when the caller must wait: it has stopped the quit and calls `resume` once the save finished or the limit passed.
 */
export function flushBeforeQuit(event: { preventDefault(): void }, o: { flush: () => Promise<void>; resume: () => void; warn: (title: string, detail: string) => void; limitMs?: number }): void {
  event.preventDefault();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((done) => (timer = setTimeout(done, o.limitMs ?? 3000)));
  void Promise.race([Promise.resolve().then(o.flush), limit])
    .catch((e: unknown) => o.warn("dictation flush on quit failed", String(e)))
    .finally(() => (clearTimeout(timer), setTimeout(o.resume, 0))); // not in the will-quit event itself: Electron ignores app.quit() there, and the app never exits
}
