import { RELOAD_KEY, selfUpdate } from "../../features/connection/self-update";
import { ignore } from "../../shared/ignore";
import { getState } from "./state";
import { getTab } from "./tabs";
import { voiceTabs } from "./voice-state";

const runningVersion = () => chrome.runtime.getManifest().version; // read when used: the module loads in tests with no browser

/** Called with each health answer: reloads this extension when the app has a newer build of it on disk and nothing is in progress. */
export const checkSelfUpdate = (disk: string | undefined) =>
  selfUpdate({
    running: runningVersion(),
    disk,
    busy: async () => {
      const s = (await getState()).status;
      const offscreen = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] }); // a chat outlives this worker's memory: its document does not
      if (voiceTabs.size > 0 || offscreen.length > 0 || (s !== "idle" && s !== "error")) return true;
      const tabs = await chrome.tabs.query({}); // a compose box is open in a page: its content script reported it
      return (await Promise.all(tabs.map((t) => (t.id === undefined ? false : getTab(t.id).then((i) => i.editing))))).some(Boolean);
    },
    attempted: async () => (await chrome.storage.local.get(RELOAD_KEY))[RELOAD_KEY] as { version: string; at: number } | undefined,
    remember: (v) => chrome.storage.local.set({ [RELOAD_KEY]: v }),
    reload: () => chrome.runtime.reload(),
  });

/** After an update the pages of open tabs still hold the old, orphaned content script: put the new one in so no tab needs a refresh. A tab that refuses (restricted page) is skipped. */
export async function reinjectContent(): Promise<void> {
  for (const t of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] })) {
    if (t.id === undefined) continue;
    await chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ["content.js"] }).catch(ignore);
  }
}

/** The headers every call to the app carries, so it can show which version of which browser is connected. */
export function clientHeaders(): Record<string, string> {
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands.map((b) => b.brand) ?? [];
  const brand = brands.find((b) => !/^(Chromium|Not.*Brand)/i.test(b)) ?? brands.find((b) => /^Chromium/i.test(b)) ?? ""; // Brave and Comet report only "Chromium": the app cannot tell them from Chrome
  return { "x-speakkit-ext-version": runningVersion(), "x-speakkit-ext-browser": brand };
}
