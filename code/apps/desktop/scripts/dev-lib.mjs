/** Calls `fn` once, `ms` after the last call; fs.watch on Windows reports one save as several events. */
export function debounce(fn, ms) {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
}

/** True for a changed path that can alter the main or preload bundle (source, not tests, build output or installed packages). */
export function triggersRebuild(file) {
  const f = String(file).replaceAll("\\", "/");
  if (/(^|\/)(node_modules|dist)\//.test(f) || /\.test\.tsx?$/.test(f)) return false;
  return /\.(ts|tsx|json|mjs|cjs|js)$/.test(f);
}

/** A preload-only change reloads the windows; anything else (main, shared, packages) needs a new process. Paths start with the watched folder's label. */
export function classifyChanges(paths) {
  const list = [...paths].map((p) => String(p).replaceAll("\\", "/"));
  return list.length > 0 && list.every((p) => p.startsWith("preload/")) ? "reload" : "restart";
}

/** Polls until `isAlive()` is false; resolves true then, or false once `timeoutMs` passed. */
export async function waitForExit({ isAlive, timeoutMs = 5000, intervalMs = 50, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  for (let waited = 0; isAlive(); waited += intervalMs) {
    if (waited >= timeoutMs) return false;
    await sleep(intervalMs);
  }
  return true;
}
