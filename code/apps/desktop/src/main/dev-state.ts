// Dev only (pnpm dev): reloads windows on a preload-only change. Window placement is kept by window-state.ts, in every build.

/** Runner messages: "reload" reloads every window (a preload-only rebuild, so the app keeps running). */
export function listenDevReload(windows: () => { webContents: { reload(): void } }[]): void {
  process.on("message", (m) => {
    if (m !== "reload") return;
    for (const w of windows()) w.webContents.reload();
    process.stdout.write("[dev] preload rebuilt, windows reloaded\n");
  });
}
