import { useEffect, useRef, useState } from "react";
import { hotkeyText } from "../../../shared/dictation/keys";
import { toDesktopError } from "../../../shared/errors";
import { errorText } from "../../../shared/error-text";
import { useT } from "../../i18n";
import { api } from "../../ui";
import { dictation, useDictation } from "../dictation";
import { models, useSpeechModels } from "../engines";
import { languageChoice, practiceStage, seenPress } from "./dictation-step";
import { etaMinutes, folderNote, modelPhase, type ModelPhase } from "./model";

type T = ReturnType<typeof useT>["t"];
interface Words {
  t: T;
  sp: Fill;
}
type SpeechView = ReturnType<typeof useSpeechModels>["view"];
type Status = ReturnType<typeof useDictation>;
export type Card = NonNullable<SpeechView>["models"][number] | undefined;
export type Run = (p: Promise<unknown>) => void;
export type Fill = (s: string) => string;

function useOnline(): boolean {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return on;
}

// Not before the chosen language is known: another model may be on disk, and dictation would be turned on for it.
function pickCard(view: SpeechView, d: Status): Card {
  if (!view || !d) return undefined;
  return languageChoice(view, d.settings.language)?.model ?? view.models.find((m) => m.inUse) ?? view.models[0];
}

const phaseOf = (card: Card, viewFailed: boolean, online: boolean) => modelPhase({ installed: !!card?.installed, transferState: card?.transfer?.state, failure: card?.failure, viewFailed, online });

function percentOf(card: Card): number {
  const kept = card?.failure && card.bytes ? card.failure.keptBytes / card.bytes : 0;
  return Math.min(100, Math.round((card?.transfer?.fraction ?? kept) * 100));
}

function useFolderChoice(t: T) {
  const [err, setErr] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const run: Run = (p) => void p.catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
  // The native folder dialog; a refused folder (read-only, not writable, too little room) comes back as a typed error.
  const chooseFolder = () =>
    void api.chooseModelsFolder().then(
      (dir) => (setErr(""), setSavedNote(folderNote(dir, t("setup.folderSet")))),
      (e: unknown) => (setSavedNote(""), setErr(errorText(toDesktopError(e)))),
    );
  return { err, savedNote, run, chooseFolder };
}

/** The download starts by itself once, when the step opens with nothing installed and nothing running. */
function useAutoDownload(card: Card, online: boolean, run: Run) {
  const started = useRef(false);
  useEffect(() => {
    if (online && card && !card.installed && !card.transfer && !card.failure && !started.current) {
      started.current = true;
      run(models.download(card.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run only sets error state
  }, [card, online]);
}

function useTryOut(card: Card, d: Status) {
  const [text, setText] = useState("");
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (card?.installed) void dictation.setEnabled(true); // the shortcut has to be live for the try-out
  }, [card?.installed]);
  const dphase = d?.phase ?? "idle";
  useEffect(() => setPressed((p) => seenPress(p, dphase)), [dphase]);
  const stage = practiceStage({ hotkeyReady: !!d?.hotkeyReady, hotkeyFailed: !!d?.hotkeyFailed, phase: dphase, pressed, text });
  return { stage, setText };
}

interface Amounts {
  pct: number;
  eta: number | null | undefined;
}

function detailText(phase: ModelPhase, { pct, eta }: Amounts, { t, sp }: Words): string {
  if (phase === "offline") return sp(t("setup.waitingConn"));
  if (phase === "failed") return sp(t("setup.stoppedAt"));
  if (phase === "downloading" && eta) return t("setup.eta").replace("{pct}", String(pct)).replace("{n}", String(eta));
  return `${pct}%`;
}

function subText(phase: ModelPhase, t: T, sp: Fill): string {
  if (phase === "ready") return t("setup.modelSubDone");
  return phase === "folder" ? t("setup.folderSub") : sp(t("setup.modelSub"));
}

function noteText(phase: ModelPhase, listening: boolean, { t, sp }: Words): string | undefined {
  if (listening) return sp(t("setup.holdNote"));
  return phase === "downloading" || phase === "starting" ? t("setup.keepGoing") : undefined;
}

/** Everything the speech model step shows: the model and its download, the folder choice and the try-out. */
export function useSpeechModelStep() {
  const { t } = useT();
  const { view, failed } = useSpeechModels();
  const d = useDictation();
  const online = useOnline();
  const card = pickCard(view, d);
  const phase = phaseOf(card, failed, online);
  const pct = percentOf(card);
  const folder = useFolderChoice(t);
  const size = card ? `${Math.round(card.bytes / 1_000_000)} MB` : "";
  const key = d ? hotkeyText(d.settings.hotkey) : "";
  const sp: Fill = (s) => s.replaceAll("{size}", size).replaceAll("{pct}", String(pct)).replaceAll("{key}", key);
  useAutoDownload(card, online, folder.run);
  const tryOut = useTryOut(card, d);
  const detail = detailText(phase, { pct, eta: etaMinutes(card?.transfer?.etaSeconds) }, { t, sp });
  const note = noteText(phase, tryOut.stage === "listening", { t, sp });
  return { ...folder, ...tryOut, d, card, phase, pct, size, sp, detail, note, sub: subText(phase, t, sp) };
}
