import { shell } from "electron";
import path from "node:path";
import type { Api, AppState, ExternalLink } from "../shared/ipc";
import { RELEASES_PAGE } from "./updates";
import { logSince } from "./log-tail";
import { LOGIN_ITEMS_PANE } from "./login-item";
import { adapterFor } from "./system/permissions";
import { createPermissions } from "./system/permissions/service";

interface SettingsDeps {
  state: AppState;
  logsDir: string;
  publish(): AppState;
}

import { PROVIDERS } from "./dictation";

/** Links the Settings pages may open; the renderer only names one. */
export const SETTINGS_LINKS: Record<Exclude<ExternalLink, "webstore">, string> = {
  "release-notes": RELEASES_PAGE,
  issues: "https://github.com/NourEldinShobier/speak-kit/issues",
  security: "https://github.com/NourEldinShobier/speak-kit/security/advisories/new",
  "openai-key": PROVIDERS.openai.keyUrl,
  "groq-key": PROVIDERS.groq.keyUrl,
  "google-key": "https://aistudio.google.com/apikey",
  "openai-data": "https://developers.openai.com/api/docs/guides/your-data",
  "groq-data": "https://console.groq.com/docs/your-data",
};

/** The IPC methods of the Settings pages that need the operating system: the log tail and permissions. */
export function createSettingsHandlers(d: SettingsDeps) {
  const logFile = path.join(d.logsDir, "main.log");
  const permissions = createPermissions({ adapter: adapterFor(process.platform), openUrl: (url) => shell.openExternal(url) });
  return {
    diagnosticsLog: (since) => logSince(logFile, since),
    dismissSettingsNotice: async () => {
      if (d.state.settingsNotice?.kind === "newer") return d.publish(); // edits are being discarded; the warning stays
      d.state.settingsNotice = null;
      return d.publish();
    },
    micAccess: async () => (await permissions.status()).states.microphone,
    openSystemSettings: async (which) => {
      if (which !== "login-items") return permissions.openSettings("microphone");
      if (process.platform !== "darwin") return false;
      await shell.openExternal(LOGIN_ITEMS_PANE);
      return true;
    },
  } satisfies Partial<{ [K in keyof Api]: Api[K] }>;
}
