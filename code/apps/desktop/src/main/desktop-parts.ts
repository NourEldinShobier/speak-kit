// The dictation service and the meetings, wired to the other desktop features.
import { clipboard } from "electron";
import type { Ctx } from "./context";
import type { DesktopOptions } from "./desktop";
import { meetingAnnouncer, rewriteAnnouncer, speechAnnouncer, type createDesktopToasts } from "./desktop-toasts";
import type { setupTray } from "./desktop-tray";
import { DictationService } from "./dictation";
import { setupMeetings, type Meetings } from "./meetings";
import type { createReading } from "./reader/service";
import { setupTranscripts } from "./transcripts";
import { transcriptNotes } from "./transcripts/notes";

type Toasts = ReturnType<typeof createDesktopToasts>["toasts"];
/** Set while a meeting is recorded: dictation must not turn other sound down then. */
interface Ducking {
  blocked: boolean;
}

export function createDictation(ctx: Ctx, o: DesktopOptions, { toasts, ducking, refreshTray }: { toasts: Toasts; ducking: Ducking; refreshTray: () => void }): DictationService {
  // The dictation service reaches the tray only through this callback, so the tray can be built after it.
  return new DictationService(
    ctx,
    {
      ...o.dictation,
      distDir: o.distDir,
      parent: o.parent,
      test: o.test,
      onRewriteFailure: rewriteAnnouncer(toasts, { copy: (text) => clipboard.writeText(text), fixKey: (provider) => (ctx.showWindow(), ctx.sendUi({ type: "fix-key", provider })) }),
      onSpeechFailure: speechAnnouncer(toasts, (provider) => (ctx.showWindow(), ctx.sendUi({ type: "fix-key", provider, speech: true }))),
      duckingBlocked: () => ducking.blocked,
    },
    refreshTray,
  );
}

export function createMeetings(
  ctx: Ctx,
  o: DesktopOptions,
  p: { toasts: Toasts; reading: ReturnType<typeof createReading>; dictation: DictationService; ducking: Ducking; tray: () => ReturnType<typeof setupTray> },
) {
  const { toasts, reading, dictation, ducking, tray } = p;
  const notes = transcriptNotes({ on: () => ctx.config.transcripts.notes, writer: "OpenAI", complete: (s, u, sig) => o.voiceChat.complete(s, u, sig) });
  let meetings: Meetings | undefined;
  const transcripts = setupTranscripts(ctx, { distDir: o.distDir, parent: o.parent, dictation, test: o.test, notes, onChanged: () => meetings?.libraryChanged() });
  const announce = meetingAnnouncer(ctx, toasts);
  let shownSecond = -1;
  meetings = setupMeetings({
    page: o.meetingPage,
    parent: o.parent,
    fake: !!o.fakeMeeting,
    library: transcripts.core,
    language: () => ctx.config.transcripts.language,
    ports: {
      pauseReading: () => {
        reading.controller.block(true);
        ctx.sendUi({ type: "pause" }); // a voice preview playing in the window
      },
      setDuckingBlocked: (on) => void (ducking.blocked = on),
    },
    onState: (s, active) => {
      if (s.state === "recording") {
        tray().refreshPanel(); // its timer
        const second = Math.floor(s.elapsedMs / 1000);
        if (second !== shownSecond) {
          shownSecond = second;
          tray().refresh(); // the time in the tooltip
        }
      }
      // "The recording continues" is no longer true once it stops.
      if (s.state !== "recording" && s.state !== "starting" && ctx.state.activity.some((a) => a.tag?.startsWith("meeting-live:"))) {
        ctx.state.activity = ctx.state.activity.filter((a) => !a.tag?.startsWith("meeting-live:"));
        ctx.publish();
      }
      if (active === !!ctx.state.meetingRecording) return;
      ctx.state.meetingRecording = active;
      if (!active) reading.controller.block(false);
      tray().refresh();
      ctx.publish();
    },
    onSilent: announce.silent,
    onTranscriptReady: announce.ready,
    warn: (t, d) => ctx.log.warn(t, d),
  });
  return { meetings, transcripts, announce };
}
