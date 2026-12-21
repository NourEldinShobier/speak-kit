/**
 * Errors that cross from main to the renderer: a closed code plus its arguments, never English text. The renderer owns the
 * wording (renderer/error-text.ts has one entry per code). Not for the HTTP wire: those errors use ERROR_CODES in
 * the protocol package.
 */

/** Arguments per code; `undefined` means the code takes none. */
export interface ErrorArgs {
  /** Anything nobody planned for; `detail` is the diagnostic of the underlying error. */
  unexpected: { detail: string };
  "server-error": { status: number; detail: string | null };
  "no-audio": undefined;
  "no-free-port": { from: number; to: number };
  "file-too-large": { name: string; mb: number };
  /** The file dropped on the library, which main never sees: the name is shown by the caller. */
  "dropped-file-too-large": { mb: number };
  "page-too-large": undefined;
  "not-a-web-address": undefined;
  "only-http": undefined;
  "too-many-redirects": { host: string };
  "local-address": { host: string };
  "no-answer": { host: string; seconds: number };
  unreachable: { host: string };
  "http-status": { host: string; status: number };
  "not-a-web-page": { host: string; type: string };
  "page-has-no-text": { host: string };
  "unsupported-type": { ext: string; supported: string };
  unreadable: { name: string; detail: string };
  "file-has-no-text": { name: string };
  "nothing-to-add": undefined;
  "bad-archive": { name: string };
  "archive-too-many-parts": { name: string; count: number };
  "archive-part-outside": { name: string };
  "archive-too-big": { name: string };
  "parse-timeout": undefined;
  "parser-exited": { exitCode: number };
  "could-not-read": undefined;
  "too-many-requests": undefined;
  "nothing-to-export": undefined;
  "file-exists": undefined;
  "mp3-failed": undefined;
  "render-failed": { detail: string | null };
  "not-exported": undefined;
  "no-selection": undefined;
  "nothing-to-read": undefined;
  "selection-unsupported": undefined;
  "shortcut-invalid": undefined;
  "shortcut-needs-modifier": undefined;
  "shortcut-needs-two": undefined;
  "shortcut-reserved": undefined;
  "shortcut-bad-key": undefined;
  "shortcut-meta-key": { platform: string };
  "shortcut-duplicate": undefined;
  "shortcut-taken": undefined;
  "update-offline": undefined;
  "update-not-found": undefined;
  "update-checksum": undefined;
  "update-interrupted": undefined;
  "update-failed": { detail: string };
  /** A model download needs more room than the drive has (K3). */
  "disk-full": { model: string; needBytes: number; freeBytes: number };
  /** The folder chosen for the models cannot be used: a dev run on the installed app's models, a folder that cannot be written, or one with too little room. */
  "models-folder-invalid": { reason: "read-only" | "not-writable" | "no-space"; needBytes: number; freeBytes: number };
  /** A downloaded model file does not match its checksum (K4). */
  "model-checksum": { model: string };
  /** The system blocks the microphone for the app (K6). */
  "mic-blocked": undefined;
  /** The browser chosen for the extension install is not one of the detected ones. */
  "browser-not-found": undefined;
  "browser-open-failed": { name: string };
  /** The IPC call came from a window the app did not create. */
  "ipc-untrusted": undefined;
  /** The IPC arguments failed validation; `issue` is the first valibot message (never the values). */
  "ipc-invalid-args": { method: string; issue: string | null };
  /** A settings change failed validation; nothing was stored. */
  "settings-invalid": { issue: string | null };
  /** config.json was written by a newer app: it is kept as it is and not changed. */
  "settings-newer": { version: number };
  /** config.json could not be written; the settings in use are back to what they were. */
  "settings-write-failed": { detail: string };
}

export type DesktopErrorCode = keyof ErrorArgs;

export type DesktopError = {
  [C in DesktopErrorCode]: ErrorArgs[C] extends undefined ? { code: C } : { code: C; args: ErrorArgs[C] };
}[DesktopErrorCode];

const PREFIX = "speakkit-error:";
/** What Electron puts before the message of a handler that threw. */
const IPC_PREFIX = /^Error invoking remote method '[^']+': (Error: )?/;

/**
 * The one tagged error of the app: `_tag` for exhaustive matching, `code`/`args` for the renderer (which owns the wording),
 * `cause` for logs only. ipcRenderer.invoke keeps only the message of a rejection, so the message is the prefix plus the
 * JSON of {code, args}; `cause` never crosses the wire. `toDesktopError` reads it back on the renderer side.
 */
export class AppError extends Error {
  readonly _tag = "AppError";
  readonly error: DesktopError;
  readonly code: DesktopErrorCode;
  constructor(error: DesktopError, options?: { cause?: unknown }) {
    super(`${PREFIX}${JSON.stringify(error)}`, options);
    this.name = "AppError";
    this.error = error;
    this.code = error.code;
  }
}

/** Old name, kept so ImportError/ServerError and the throw sites keep compiling; rename them to AppError in their own milestones. */
export { AppError as DesktopFault };

/** Whatever was thrown, as a DesktopError: an AppError (also after an IPC hop) keeps its code, anything else becomes `unexpected`. */
export function toDesktopError(e: unknown): DesktopError {
  if (e instanceof AppError) return e.error;
  const message = e instanceof Error ? e.message : String(e);
  const at = message.indexOf(PREFIX);
  if (at >= 0) {
    try {
      return JSON.parse(message.slice(at + PREFIX.length)) as DesktopError;
    } catch {
      // not our JSON after all: report the text as it is
    }
  }
  return { code: "unexpected", args: { detail: message.replace(IPC_PREFIX, "") } };
}
