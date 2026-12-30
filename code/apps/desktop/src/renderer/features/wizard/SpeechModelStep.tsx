import { useEffect, useRef, useState } from "react";
import { Banner, Button, Icon } from "@speakkit/ui";
import { hotkeyText } from "../../../shared/dictation/keys";
import { dictation, useDictation } from "../dictation";
import "../../../shared/i18n/packs/dictpages";
import "../dictation/dictation-page.css";
import { StatusCard } from "../dictation/StatusCard";
import { models, useSpeechModels } from "../engines";
import { toDesktopError } from "../../../shared/errors";
import { errorText } from "../../../shared/error-text";
import { useT } from "../../i18n";
import { api } from "../../ui";
import { Foot, Back, Frame } from "./Frame";
import { languageChoice, practiceStage, seenPress } from "./dictation-step";
import { etaMinutes, folderNote, modelPhase, type ModelPhase } from "./model";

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

const TONE: Record<ModelPhase, string> = { folder: "red", failed: "red", offline: "amber", ready: "green", downloading: "blue", starting: "blue" };

/** Step 2: the speech model for the chosen language downloads here, and the shortcut is tried while it does. */
export function SpeechModelStep({ onBack, onNext }: { onBack(): void; onNext(): void }) {
  const { t } = useT();
  const { view, failed } = useSpeechModels();
  const d = useDictation();
  const online = useOnline();
  const [text, setText] = useState("");
  const [pressed, setPressed] = useState(false);
  const started = useRef(false);
  // Not before the chosen language is known: another model may be on disk, and dictation would be turned on for it.
  const card = view && d ? (languageChoice(view, d.settings.language)?.model ?? view.models.find((m) => m.inUse) ?? view.models[0]) : undefined;
  const phase = modelPhase({ installed: !!card?.installed, transferState: card?.transfer?.state, failure: card?.failure, viewFailed: failed, online });
  const kept = card?.failure && card.bytes ? card.failure.keptBytes / card.bytes : 0;
  const pct = Math.min(100, Math.round((card?.transfer?.fraction ?? kept) * 100));
  const [err, setErr] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const run = (p: Promise<unknown>) => void p.catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
  // The native folder dialog; a refused folder (read-only, not writable, too little room) comes back as a typed error.
  const chooseFolder = () =>
    void api.chooseModelsFolder().then(
      (dir) => (setErr(""), setSavedNote(folderNote(dir, t("setup.folderSet")))),
      (e: unknown) => (setSavedNote(""), setErr(errorText(toDesktopError(e)))),
    );
  const size = card ? `${Math.round(card.bytes / 1_000_000)} MB` : "";
  const key = d ? hotkeyText(d.settings.hotkey) : "";
  const sp = (s: string) => s.replaceAll("{size}", size).replaceAll("{pct}", String(pct)).replaceAll("{key}", key);

  // The download starts by itself once, when the step opens with nothing installed and nothing running.
  useEffect(() => {
    if (online && card && !card.installed && !card.transfer && !card.failure && !started.current) {
      started.current = true;
      run(models.download(card.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run only sets error state
  }, [card, online]);
  useEffect(() => {
    if (card?.installed) void dictation.setEnabled(true); // the shortcut has to be live for the try-out
  }, [card?.installed]);
  const dphase = d?.phase ?? "idle";
  useEffect(() => setPressed((p) => seenPress(p, dphase)), [dphase]);
  const stage = practiceStage({ hotkeyReady: !!d?.hotkeyReady, hotkeyFailed: !!d?.hotkeyFailed, phase: dphase, pressed, text });

  const retry = () => card && run(models.download(card.id));
  const paused = card?.transfer?.state === "paused";
  const eta = etaMinutes(card?.transfer?.etaSeconds);
  let detail = `${pct}%`;
  if (phase === "offline") detail = sp(t("setup.waitingConn"));
  else if (phase === "failed") detail = sp(t("setup.stoppedAt"));
  else if (phase === "downloading" && eta) detail = t("setup.eta").replace("{pct}", String(pct)).replace("{n}", String(eta));
  const waiting = phase === "downloading" || phase === "starting" ? t("setup.keepGoing") : undefined;
  const note = stage === "listening" ? sp(t("setup.holdNote")) : waiting;

  const cause = (card?.failure?.message ?? "")
    .trim()
    .slice(0, 200)
    .replace(/[.!?]*$/, ".");
  const pending = () => (phase === "folder" ? t("setup.folderSub") : sp(t("setup.modelSub")));
  const hero = phase === "ready" ? t("setup.modelSubDone") : pending();
  return (
    <Frame
      at={1}
      title={t("setup.modelTitle")}
      sub={hero}
      foot={
        <Foot note={note} back={<Back onClick={onBack} />}>
          <Button variant="primary" size="lg" onClick={onNext}>
            {t("setup.continue")}
          </Button>
        </Foot>
      }
    >
      {phase === "offline" && (
        <Banner tone="warning" title={t("setup.offlineTitle")}>
          {t("setup.offlineBody")}
        </Banner>
      )}
      {phase === "failed" && (
        <Banner tone="error" title={t("setup.failedTitle")} action={<Button onClick={retry}>{t("setup.tryAgain")}</Button>}>
          {sp(t("setup.failedBody")).replace("{cause}", cause)}
        </Banner>
      )}
      {err && (
        <Banner tone="error" title={t("setup.saveFailed")}>
          {err}
        </Banner>
      )}
      {savedNote && <Banner tone="info">{savedNote}</Banner>}
      {phase === "folder" && (
        <>
          <Banner tone="error" title={t("setup.folderTitle")} action={<Button onClick={() => void models.openModelsFolder()}>{t("setup.openFolder")}</Button>}>
            {t("setup.folderBody")}
          </Banner>
          <div className="lm-card sk-card">
            <div className="sk-row">
              <span className="sk-tile sk-tile--grey">
                <Icon name="file-text" size={18} />
              </span>
              <div className="sk-row__text">
                <strong>{t("setup.chooseTitle")}</strong>
                <span>{t("setup.chooseBody")}</span>
                <span>{t("setup.chooseNote")}</span>
              </div>
              <Button onClick={chooseFolder}>{t("setup.chooseFolder")}</Button>
            </div>
          </div>
        </>
      )}
      {phase !== "folder" && (
        <div className="lm-card sk-card" data-testid="model-card">
          <div className="sk-row">
            <span className={`sk-tile sk-tile--${TONE[phase]}`}>
              <Icon name={phase === "ready" ? "circle-check" : "download"} size={18} />
            </span>
            <div className="sk-row__text sk-xfer">
              {phase === "ready" ? (
                <strong>{t("setup.modelReady")}</strong>
              ) : (
                <>
                  <span className="sk-xfer__top">
                    <strong>{t("setup.modelNameSize").replace("{size}", size)}</strong>
                    <span>{detail}</span>
                  </span>
                  <span className={`sk-bar sk-bar--${TONE[phase]}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <i style={{ width: `${pct}%` }} />
                  </span>
                </>
              )}
            </div>
            {phase === "ready" && <span className="sk-row__side">{t("setup.modelDownloaded")}</span>}
            {phase === "downloading" && card && (
              <Button variant="ghost" onClick={() => run(paused ? models.download(card.id) : models.pauseDownload(card.id))}>
                {paused ? t("setup.resume") : t("setup.pause")}
              </Button>
            )}
          </div>
        </div>
      )}
      {phase !== "folder" && (
        <section className="sk-try">
          {/* The Dictation page's own card; its try field reports what was typed here. */}
          {/* Not before dictation can run: until then nothing has looked for a microphone, and the card would report none. */}
          {d && (card?.installed || d.settings.enabled) && (
            <div
              className="lm-card sk-card"
              onInput={(e) => {
                const f = e.target as HTMLInputElement;
                if (f.type === "text") setText(f.value);
              }}
            >
              <StatusCard s={d} />
            </div>
          )}
          {stage === "listening" && (
            <div className="sk-note sk-note--blue" role="status">
              <Icon name="microphone" size={18} />
              <span>
                <strong>{t("setup.listeningTitle")}</strong>
                {sp(t("setup.listeningBody"))}
              </span>
            </div>
          )}
          {stage === "worked" && (
            <div className="sk-note sk-note--green" role="status">
              <Icon name="circle-check" size={18} />
              <span>
                <strong>{t("setup.workedTitle")}</strong>
                {t("setup.workedBody")}
              </span>
            </div>
          )}
        </section>
      )}
    </Frame>
  );
}
