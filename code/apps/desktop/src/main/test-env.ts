import { app } from "electron";
import { parseDevUrl } from "./dev-url";

/**
 * Test-only switches read from the environment. A packaged app ignores them, so a variable set in the user's session
 * cannot swap the updater, fix the pairing token or open the test hook. (SPEAKKIT_ENGINE, _USER_DATA and _PORT stay
 * honoured everywhere: the packaged smoke test runs the installed build with them. SPEAKKIT_UPDATE_URL is also honoured by a packaged build
 * that runs in an isolated SPEAKKIT_USER_DATA folder, which is how the update end-to-end run drives the installed app.)
 */
export const testEnv = () => {
  const on = !app.isPackaged;
  const e = process.env;
  const testing = on && !!e.SPEAKKIT_TEST;
  return {
    /** End-to-end runs: a meeting records made-up sound. */
    fakeMeeting: testing && !!e.SPEAKKIT_FAKE_MEETING,
    /** Installs the test hook (globalThis.__speakkit) and simulates the OS for shortcuts and toasts. */
    hook: testing,
    fakeMic: testing ? e.SPEAKKIT_FAKE_MIC || undefined : undefined,
    fakeUpdate: on ? e.SPEAKKIT_FAKE_UPDATE || undefined : undefined,
    token: on ? e.SPEAKKIT_TOKEN || undefined : undefined,
    /** Lets the library fetch pages from this machine (the e2e web server listens on loopback). */
    allowLocalUrls: testing,
    /** Fake OpenAI address for the voice chat end-to-end run; the key is sent there, so a normal or packaged build never reads it. */
    openaiBaseUrl: testing ? e.SPEAKKIT_OPENAI_BASE_URL || undefined : undefined,
    /** Test windows are fully transparent, inactive and off the taskbar (set by the test harness; SHOW_TEST_WINDOWS=1 shows them). */
    hideWindows: on && e.SPEAKKIT_HIDE_WINDOWS === "1" && !e.SHOW_TEST_WINDOWS,
    /** Vite dev server for the renderer (pnpm dev); only an unpackaged run reads it, and a shipped build also drops the code that uses it. */
    devUrl: on ? parseDevUrl(e.SPEAKKIT_DEV_URL) : undefined,
    /** Feed address that replaces GitHub Releases; never read by a packaged build on the user's own data. */
    updateUrl: on || e.SPEAKKIT_USER_DATA ? e.SPEAKKIT_UPDATE_URL || undefined : undefined,
  };
};

export function fakeMicSwitches(file?: string): void {
  if (!file) return;
  app.commandLine.appendSwitch("use-fake-device-for-media-stream");
  app.commandLine.appendSwitch("use-file-for-fake-audio-capture", file);
}
