import { Notification } from "electron";
import { appIcon } from "./icon";
import type { Activity } from "../shared/ipc";
import type { Ctx } from "./context";
import type { EngineState } from "@speakkit/protocol";
import { noticeFor } from "./notify-rules";
import { PROVIDERS, type RewriteFailureReason } from "./dictation";
import { at } from "../shared/i18n";
import "../shared/i18n/packs/tidying";
import type { RewriteProviderId } from "../shared/dictation/settings";
import { ToastCenter, type NotifyEvent, type ToastAction } from "./toasts";
import { logFailed } from "./log-failed";

const BELL_KIND: Record<NotifyEvent, Activity["kind"]> = {
  "reading-error": "error",
  "export-done": "export",
  "engine-error": "error",
  "update-ready": "update",
  "rewrite-error": "error",
  "rewrite-copied": "info",
  "meeting-notice": "error",
  "transcript-ready": "export",
};

export interface ShownToast {
  title: string;
  body: string;
  silent: boolean;
  onClick?: (() => void) | undefined;
  action?: ToastAction | undefined;
}

/** The one path every native notification takes. With the test hook the toasts are recorded in `shown` as well, and SPEAKKIT_QUIET_NOTIFY keeps them off screen. */
export function createDesktopToasts(ctx: Ctx, test: boolean) {
  const shown: ShownToast[] = [];
  const toasts = new ToastCenter({
    looking: ctx.looking,
    show: (t) => {
      if (test) shown.push(t);
      if (process.env.SPEAKKIT_QUIET_NOTIFY || !Notification.isSupported()) return;
      const n = new Notification({ title: t.title, body: t.body, silent: t.silent, icon: appIcon(), ...(t.action && { actions: [{ type: "button" as const, text: t.action.label }] }) });
      if (t.onClick) n.on("click", t.onClick);
      const { action } = t;
      if (action) n.on("action", () => action.run());
      n.show();
    },
    bell: (event, title, body, tag) => {
      if (tag === undefined) ctx.addActivity(BELL_KIND[event], title, body);
      else ctx.addActivity(BELL_KIND[event], title, body, tag);
      ctx.publish();
    },
    now: Date.now,
    quiet: () => ctx.config.doNotDisturb,
  });
  return { toasts, shown };
}

/** The engine changed state: tell the user about a failure. */
export const engineAnnouncer = (ctx: Ctx, toasts: ToastCenter) => (prev: EngineState | undefined, next: EngineState, detail: string | undefined) => {
  const n = noticeFor(prev, next, detail);
  if (!n) return;
  toasts.notify({
    event: n.event,
    taskKey: n.taskKey,
    title: n.title,
    body: n.body,
    onClick: () => {
      ctx.showWindow();
      ctx.sendUi({ type: "nav", page: "dictation", tab: "models" });
    },
  });
};

/** What the buttons of the failure toast do. */
export interface RewriteToastPorts {
  copy(text: string): void;
  /** Opens the window on the key dialog of this service. */
  fixKey(provider: RewriteProviderId): void;
}

/**
 * A dictation was pasted as spoken because the online writer failed: say why, at most once in 5 minutes for each reason.
 * "Copy tidied text" tidies the same words again and only copies them, so nothing is ever pasted twice.
 */
export const rewriteAnnouncer = (toasts: ToastCenter, ports: RewriteToastPorts) => {
  let copies = 0;
  return (provider: RewriteProviderId, reason: RewriteFailureReason, again: () => Promise<string | undefined>) => {
    const vars = { service: PROVIDERS[provider].name };
    const copyAgain = async () => {
      // The toast below tells the person that the copy failed.
      const text = await again().catch(logFailed("rewrite.copy-again"));
      if (text !== undefined) ports.copy(text);
      toasts.notify({
        event: "rewrite-copied",
        taskKey: String(++copies),
        title: at(text === undefined ? "rewrite.copyFailedTitle" : "rewrite.copiedTitle"),
        body: at(text === undefined ? "rewrite.copyFailedBody" : "rewrite.copiedBody", { key: process.platform === "darwin" ? "Cmd" : "Ctrl" }),
      });
    };
    const action: ToastAction =
      reason === "refused" || reason === "no-key" ? { label: at("rewrite.fixKey"), run: () => ports.fixKey(provider) } : { label: at("rewrite.copy"), run: () => void copyAgain() };
    toasts.notify({ event: "rewrite-error", taskKey: reason, throttleMs: 5 * 60_000, title: at("rewrite.failedTitle"), body: at(`rewrite.reason.${reason}`, vars), action, onClick: action.run });
  };
};

/** Online speech to text failed and this computer did it instead: at most once in 5 minutes for each reason. */
export const speechAnnouncer = (toasts: ToastCenter, fixKey: (provider: RewriteProviderId) => void) => (provider: RewriteProviderId, reason: RewriteFailureReason) => {
  const service = PROVIDERS[provider].name;
  const run = () => fixKey(provider);
  const fix = reason === "refused" || reason === "no-key" ? { action: { label: at("rewrite.fixKey"), run }, onClick: run } : {};
  // The "too long" reason names tidying, so a slow answer reads as unreachable.
  const why = at(`rewrite.reason.${reason === "timeout" ? "unreachable" : reason}`, { service });
  toasts.notify({ event: "rewrite-error", taskKey: `speech:${reason}`, throttleMs: 5 * 60_000, title: at("tidy.toastTitle", { service }), body: at("tidy.toastBody", { reason: why }), ...fix });
};

/** The three things a meeting says on its own: a silent track, a finished transcript, and that closing the window does not stop it. */
export const meetingAnnouncer = (ctx: Ctx, toasts: ToastCenter) => {
  const open =
    (id: string, recording = false) =>
    () => {
      ctx.showWindow();
      ctx.sendUi({ type: "open-meeting", id, ...(recording && { recording }) });
    };
  const stillSaid = new Set<string>();
  return {
    silent: (track: "you" | "others", meetingId: string) =>
      void toasts.notify({
        event: "meeting-notice",
        taskKey: `${meetingId}:${track}`,
        tag: `meeting-live:${meetingId}:${track}`,
        title: at("meeting.silentTitle"),
        body: at(track === "you" ? "meeting.silentYou" : "meeting.silentOthers"),
        onClick: open(meetingId, true),
      }),
    ready: ({ id, title, durationSec }: { id: string; title: string; durationSec: number }) =>
      void toasts.notify({
        event: "transcript-ready",
        taskKey: id,
        title: at("meeting.readyTitle"),
        body: at("meeting.readyBody", { title, minutes: Math.max(1, Math.round(durationSec / 60)) }),
        onClick: open(id),
      }),
    stillRecording: (meetingId: string) => {
      if (stillSaid.has(meetingId)) return;
      stillSaid.add(meetingId);
      toasts.notify({
        event: "meeting-notice",
        taskKey: `${meetingId}:still`,
        tag: `meeting-live:${meetingId}:still`,
        title: at("meeting.stillTitle"),
        body: at("meeting.stillBody"),
        onClick: open(meetingId, true),
      });
    },
  };
};
