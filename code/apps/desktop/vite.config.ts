import { defineConfig, type Plugin } from "vite-plus";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { devCsp } from "./dev-csp";
import { includeTestCode, nodeBuild } from "./node-build";

const root = path.dirname(fileURLToPath(import.meta.url));

/** One `vp build` produces dist/renderer, dist/main and dist/preload. */
const electronProcesses = (): Plugin => ({
  name: "speakkit-electron-processes",
  apply: "build",
  async closeBundle() {
    await nodeBuild("src/main/index.ts", "dist/main", "es", "index.js");
    await nodeBuild("src/main/export/mp3-worker.ts", "dist/main", "es", "mp3-worker.js", { empty: false });
    await nodeBuild("src/main/library/parse/worker.ts", "dist/main", "es", "parse-worker.js", { empty: false });
    await nodeBuild("src/preload/index.ts", "dist/preload", "cjs", "index.cjs");
    await nodeBuild("src/preload/tray-panel.ts", "dist/preload", "cjs", "tray-panel.cjs", { empty: false });
    await nodeBuild("src/preload/meeting-recorder.ts", "dist/preload", "cjs", "meeting-recorder.cjs", { empty: false });
  },
});

// These files use what the whole machine shares: the clipboard, the keyboard and the window in front (dictation-os), and the CPU budgets (perf).
// Another Electron spec running beside them copies, types or covers the screen, so they run alone, after every other file.
const ALONE = ["tests/dictation-os.test.ts", "tests/perf.test.ts"];
/** dictation-os takes over the real keyboard, so it runs only where SPEAKKIT_REAL_INPUT is 1 (CI). */
const asked = (file: string) => !file.endsWith("dictation-os.test.ts") || process.env.SPEAKKIT_REAL_INPUT === "1";

export default defineConfig({
  root: path.join(root, "src/renderer"),
  base: "./",
  define: { __TEST_CODE__: JSON.stringify(includeTestCode()) },
  plugins: [react(), electronProcesses(), devCsp()],
  build: {
    outDir: path.join(root, "dist/renderer"),
    emptyOutDir: true,
    target: "chrome140",
    // The app, the hidden audio page that plays a reading, the two dictation windows (the HUD pill and the hidden microphone page).
    rollupOptions: {
      input: Object.fromEntries(["index", "audio", "hud", "recorder", "decoder", "tray-panel", "meeting-recorder"].map((n) => [n, path.join(root, `src/renderer/${n}.html`)])),
    },
  },
  test: {
    root,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    projects: [
      { extends: true, test: { name: "parallel", include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.ts"], exclude: ["**/node_modules/**", "**/dist/**", ...ALONE] } },
      { extends: true, test: { name: "alone", include: ALONE.filter(asked), fileParallelism: false, sequence: { groupOrder: 2 } } },
    ],
  },
});
