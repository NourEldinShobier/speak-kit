import { Notification } from "electron";
import { appIcon } from "./icon";
import type { Activity } from "../shared/ipc";
import type { Ctx } from "./context";
import type { EngineState } from "@speakkit/protocol";
import { noticeFor } from "./notify-rules";
import { PROVIDERS, type RewriteFailureReason } from "./dictation";
import { at } from "../shared/i18n";
import type { RewriteProviderId } from "../shared/dictation/settings";
import { ToastCenter, type NotifyEvent } from "./toasts";

const BELL_KIND: Record<NotifyEvent, Activity["kind"]> = {
  "reading-error": "error",
  "export-done": "export",
  "engine-error": "error",
  "update-ready": "update",
  "rewrite-error": "error",
  "meeting-notice": "error",
  "transcript-ready": "export",
};

export interface ShownToast {
  title: string;
  body: string;
  silent: boolean;
  onClick?: (() => void) | undefined;
}

/** The one path every native notification takes. With the test hook the toasts are recorded in `shown` as well, and SPEAKKIT_QUIET_NOTIFY keeps them off screen. */
export function createDesktopToasts(ctx: Ctx, test: boolean) {
  const shown: ShownToast[] = [];
  const toasts = new ToastCenter({
    looking: ctx.looking,
    show: (t) => {
      if (test) shown.push(t);
      if (process.env.SPEAKKIT_QUIET_NOTIFY || !Notification.isSupported()) return;
      const n = new Notification({ title: t.title, body: t.body, silent: t.silent, icon: appIcon() });
      if (t.onClick) n.on("click", t.onClick);
      n.show();
    },
    bell: (event, title, body) => {
      ctx.addActivity(BELL_KIND[event], title, body);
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

/** A dictation was pasted as spoken because the online writer failed: say why, at most once in 5 minutes for each reason. */
export const rewriteAnnouncer = (toasts: ToastCenter) => (provider: RewriteProviderId, reason: RewriteFailureReason) => {
  toasts.notify({
    event: "rewrite-error",
    taskKey: reason,
    throttleMs: 5 * 60_000,
    title: at("rewrite.failedTitle"),
    body: at("rewrite.failedBody", { reason: at(`rewrite.reason.${reason}`, { service: PROVIDERS[provider].name }) }),
  });
};

/** The three things a meeting says on its own: a silent track, a finished transcript, and that closing the window does not stop it. */
export const meetingAnnouncer = (ctx: Ctx, toasts: ToastCenter) => {
  const open = () => {
    ctx.showWindow();
    ctx.sendUi({ type: "nav", page: "history" });
  };
  const stillSaid = new Set<string>();
  return {
    silent: (track: "you" | "others", meetingId: string) =>
      void toasts.notify({ event: "meeting-notice", taskKey: `${meetingId}:${track}`, title: at("meeting.silentTitle"), body: at(track === "you" ? "meeting.silentYou" : "meeting.silentOthers"), onClick: ctx.showWindow }),
    ready: ({ id, title }: { id: string; title: string }) => void toasts.notify({ event: "transcript-ready", taskKey: id, title: at("meeting.readyTitle"), body: at("meeting.readyBody", { title }), onClick: open }),
    stillRecording: (meetingId: string) => {
      if (stillSaid.has(meetingId)) return;
      stillSaid.add(meetingId);
      toasts.notify({ event: "meeting-notice", taskKey: `${meetingId}:still`, title: at("meeting.stillTitle"), body: at("meeting.stillBody"), onClick: ctx.showWindow });
    },
  };
};
