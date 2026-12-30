import { app, BrowserWindow, ipcMain, shell, systemPreferences, type WebContents } from "electron";
import { PERMISSION_METHODS, PERMISSIONS_EVENT, permissionChannel, type PermissionMethod } from "../../../shared/permissions/channels";
import { PERMISSION_ARGS, type PermissionsBridge, type PermissionsStatus } from "../../../shared/permissions/contract";
import { registerValidatedIpc } from "../../ipc-register";
import { loadMacNative } from "../../dictation";
import { macAdapter, noPermissionsAdapter, windowsAdapter, type MacHost } from "./adapters";
import { createPermissions, pollWhileVisible, type Permissions } from "./service";

const macHost: MacHost = {
  secureInput: async () => (await loadMacNative()).secureInput(),
  misplaced: () => app.isPackaged && !app.isInApplicationsFolder(),
  move: (onConflict) =>
    app.moveToApplicationsFolder({
      conflictHandler: () => {
        onConflict();
        return false; // an existing copy is never replaced
      },
    }),
};

export function adapterFor(platform: NodeJS.Platform) {
  if (platform === "darwin") return macAdapter(systemPreferences, async () => (await loadMacNative()).inputMonitoring, macHost);
  return platform === "win32" ? windowsAdapter(systemPreferences) : noPermissionsAdapter;
}

/**
 * The permissions service for this operating system, wired to the app window: the Settings pages read the status, ask for a permission and open its
 * settings pane through the bridge, and the window hears every change. Call `refresh` when the window gets focus back.
 */
export function setupPermissions(
  window: () => WebContents | undefined,
  onStatus?: (status: PermissionsStatus) => void,
  micDevice?: () => "no-device" | "device-busy" | null,
): Permissions & { refresh(): void } {
  const permissions = createPermissions({
    adapter: adapterFor(process.platform),
    openUrl: (url) => shell.openExternal(url),
    ...(micDevice && { micDevice }),
    onChange(status) {
      onStatus?.(status);
      const contents = window();
      if (contents && !contents.isDestroyed()) contents.send(PERMISSIONS_EVENT, status);
    },
  });
  const handlers: Pick<PermissionsBridge, PermissionMethod> = {
    status: () => permissions.status(),
    request: (id) => permissions.request(id),
    openSettings: (id) => permissions.openSettings(id),
    restart: async () => {
      app.relaunch();
      app.exit(0);
    },
    moveToApplications: async () => permissions.moveToApplications(),
  };
  registerValidatedIpc<PermissionMethod>(ipcMain, {
    methods: PERMISSION_METHODS,
    channel: permissionChannel,
    args: PERMISSION_ARGS,
    handler: (m) => handlers[m] as (...a: unknown[]) => unknown,
    trusted: (e) => e.sender === window(),
  });
  const refresh = () => void permissions.status();
  // Secure Input comes and goes with no event: read it again every few seconds while a window of ours is on screen (and on focus, by the caller).
  if (process.platform === "darwin") pollWhileVisible(() => BrowserWindow.getAllWindows().some((w) => w.isVisible() && !w.isMinimized()), refresh);
  return { ...permissions, refresh };
}
