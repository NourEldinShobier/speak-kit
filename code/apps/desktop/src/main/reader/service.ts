import { applyReadAs } from "@speakkit/dictation";
import type { Ctx } from "../context";
import { toDesktopError } from "../../shared/errors";
import type { PreviewAudio } from "../../shared/ipc";
import type { ReaderCommand, ReaderSource, ReaderState } from "../../shared/reader";
import type { ToastCenter } from "../toasts";
import { captureSelection } from "../system/selection";
import { sendCopyKeys } from "../system/keys";
import { electronClipboard } from "../system/clipboard";
import { AudioWindow } from "./audio-window";
import { errorText } from "../../shared/error-text";
import { ReaderController } from "./controller";
import { at } from "../../shared/i18n";
import "../../shared/i18n/packs/main";

/** A finished or failed reading stays this long (media controls offer Play again), then the audio page goes away. */
const LINGER_MS = 6000;

export interface Reading {
  readonly controller: ReaderController;
  readSelection(): Promise<void>;
  readText(text: string, source: ReaderSource): boolean;
  command(c: ReaderCommand): void;
  started(epoch: number, index: number): void;
  done(epoch: number, index: number): void;
  owns(contents: Electron.WebContents): boolean;
  dispose(): void;
}

const audioPlayer = (win: AudioWindow): ConstructorParameters<typeof ReaderController>[0]["player"] => ({
  chunk: (epoch, index, audio) => win.sendUi({ type: "chunk", epoch, index, audio }),
  pause: () => win.sendUi({ type: "player", op: "pause" }),
  resume: () => win.sendUi({ type: "player", op: "resume" }),
  flush: () => win.sendUi({ type: "player", op: "flush" }),
});

/** Copies the selection of the app in front and reads it; a second request while one is being captured is ignored. */
function selectionReader(ctx: Ctx, controller: ReaderController, readText: (text: string, source: ReaderSource) => boolean) {
  let capturing = false;
  return async () => {
    if (capturing || controller.blocked) return;
    capturing = true;
    try {
      const text = await captureSelection({ clip: electronClipboard, copy: sendCopyKeys, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
      if (text.trim()) readText(text, "selection");
      else controller.fail({ code: "no-selection" });
    } catch (e) {
      ctx.log.warn("reading the selection failed", e instanceof Error ? e.message : e);
      controller.fail(toDesktopError(e));
    } finally {
      capturing = false;
    }
  };
}

/** Starts reading a text, unless reading is blocked; a text with nothing in it to read is reported. */
function textReader(controller: ReaderController) {
  return (text: string, source: ReaderSource) => {
    if (controller.blocked) return false;
    const ok = controller.start(text, source);
    if (!ok) controller.fail({ code: "nothing-to-read" });
    return ok;
  };
}

/** One Windows notice per failure (the same error object), however often the error state is published. Never throttled: a second "nothing selected" must show too. */
function errorNotifier(ctx: Ctx, toasts: ToastCenter) {
  let last: ReaderState["error"];
  let seq = 0;
  return (s: ReaderState) => {
    if (s.status === "error" && s.error !== last) {
      last = s.error;
      toasts.notify({ event: "reading-error", taskKey: String(++seq), title: at("toast.readErrorTitle"), body: s.error ? errorText(s.error) : at("err.generic"), onClick: ctx.showWindow });
    } else if (s.status !== "error") last = null;
  };
}

/**
 * Reading from anywhere: global shortcuts and the tray all end up here. Owns the reader controller and the
 * hidden audio page, which plays the audio (and offers it to Windows media controls) and exists only while something is being read.
 */
export function createReading(ctx: Ctx, toasts: ToastCenter, onChange: (r: ReaderState) => void): Reading {
  const audio = new AudioWindow(
    () => ctx.state,
    (why) => {
      ctx.log.error("the audio page was lost", why);
      controller.fail({ code: "unexpected", args: { detail: why } });
    },
  );
  ctx.sinks.add((state) => audio.sendState(state));
  let linger: NodeJS.Timeout | undefined;
  const notifyError = errorNotifier(ctx, toasts);

  const onState = (s: ReaderState) => {
    ctx.state.reader = s;
    clearTimeout(linger);
    if (s.status === "idle") audio.close();
    else {
      if (s.status !== "error") audio.open(); // an error without a reading (nothing selected) has nothing to play
      if (s.status === "finished" || s.status === "error") linger = setTimeout(() => controller.command({ type: "stop" }), LINGER_MS);
    }
    notifyError(s);
    onChange(s);
    ctx.publish();
  };

  const controller: ReaderController = new ReaderController({
    synth: (req, signal): Promise<PreviewAudio> => ctx.server.speak({ ...req, text: applyReadAs(req.text, ctx.config.dictation.readAs) }, signal),
    voice: () => ctx.config.voice,
    speed: () => ctx.config.speed,
    emit: onState,
    player: audioPlayer(audio),
  });

  const readText = textReader(controller);
  const readSelection = selectionReader(ctx, controller, readText);

  return {
    controller,
    readText,
    readSelection,
    command: (c) => controller.command(c),
    started: (epoch, index) => controller.started(epoch, index),
    done: (epoch, index) => controller.done(epoch, index),
    owns: (contents) => audio.owns(contents),
    dispose() {
      clearTimeout(linger);
      audio.close();
    },
  };
}
