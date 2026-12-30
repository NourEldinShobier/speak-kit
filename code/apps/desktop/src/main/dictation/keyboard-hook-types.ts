/** What the keyboard hook needs from the operating system. */
import type { VirtualKey } from "./types";

export interface HookKey {
  vk: VirtualKey;
  /** KBDLLHOOKSTRUCT flags. */
  flags: number;
  /** dwExtraInfo of the event. */
  extra: number;
  down: boolean;
}

export interface InstalledHook {
  uninstall(): void;
}

/** A mouse button change as the low-level mouse hook reports it, already reduced to a virtual-key code (right 0x02, middle 0x04, X1 0x05, X2 0x06, left 0x01). Moves and the wheel never get here. The hook only watches clicks: they end a hold or a double-tap window. */
export interface HookClick {
  vk: VirtualKey;
  down: boolean;
  extra: number;
  flags: number;
}

/** The operating system side of the hotkey: one low-level hook and the real keyboard state. */
export interface HookBackend {
  /** `onKey` runs inside the hook callback and returns whether to swallow the key. Throws when the system refuses the hook. */
  install(onKey: (key: HookKey) => boolean, onFault: (error: unknown) => void): InstalledHook;
  keyIsDown(vk: VirtualKey): boolean;
  /** Presses and releases a key no program uses, tagged as this app's own input. */
  injectMask?(): void;
  /** The mouse hook; absent where the platform has none. */
  /** Identity of the window in front; when it changes the hook is installed again (some programs install their own hook late and sit in front of ours). */
  foregroundId?(): string;
  installMouse?(onClick: (click: HookClick) => boolean, onFault: (error: unknown) => void): InstalledHook;
}
