import { Banner, Button, Icon } from "@speakkit/ui";
import { useT } from "../../i18n";
import { StatusCard, type useDictation } from "../dictation";
import { models } from "../engines";
import type { ModelPhase } from "./model";
import type { Card, Fill, Run } from "./speech-model-state";

const TONE: Record<ModelPhase, string> = { folder: "red", failed: "red", offline: "amber", ready: "green", downloading: "blue", starting: "blue" };

interface BannersProps {
  phase: ModelPhase;
  card: Card;
  sp: Fill;
  run: Run;
  err: string;
  savedNote: string;
}

/** What went wrong or was saved: offline, a failed download, a refused folder. */
export function ModelBanners({ phase, card, sp, run, err, savedNote }: BannersProps) {
  const { t } = useT();
  const retry = () => card && run(models.download(card.id));
  const cause = (card?.failure?.message ?? "")
    .trim()
    .slice(0, 200)
    .replace(/[.!?]*$/, ".");
  return (
    <>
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
    </>
  );
}

/** The models folder cannot be used: open it, or choose another. */
export function FolderProblem({ chooseFolder }: { chooseFolder(): void }) {
  const { t } = useT();
  return (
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
  );
}

interface ModelCardProps {
  phase: ModelPhase;
  card: Card;
  pct: number;
  size: string;
  detail: string;
  run: Run;
}

function Transfer({ phase, pct, size, detail }: Omit<ModelCardProps, "card" | "run">) {
  const { t } = useT();
  if (phase === "ready") return <strong>{t("setup.modelReady")}</strong>;
  return (
    <>
      <span className="sk-xfer__top">
        <strong>{t("setup.modelNameSize").replace("{size}", size)}</strong>
        <span>{detail}</span>
      </span>
      <span className={`sk-bar sk-bar--${TONE[phase]}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${pct}%` }} />
      </span>
    </>
  );
}

export function ModelCard({ card, run, ...transfer }: ModelCardProps) {
  const { t } = useT();
  const { phase } = transfer;
  const paused = card?.transfer?.state === "paused";
  return (
    <div className="lm-card sk-card" data-testid="model-card">
      <div className="sk-row">
        <span className={`sk-tile sk-tile--${TONE[phase]}`}>
          <Icon name={phase === "ready" ? "circle-check" : "download"} size={18} />
        </span>
        <div className="sk-row__text sk-xfer">
          <Transfer {...transfer} />
        </div>
        {phase === "ready" && <span className="sk-row__side">{t("setup.modelDownloaded")}</span>}
        {phase === "downloading" && card && (
          <Button variant="ghost" onClick={() => run(paused ? models.download(card.id) : models.pauseDownload(card.id))}>
            {paused ? t("setup.resume") : t("setup.pause")}
          </Button>
        )}
      </div>
    </div>
  );
}

interface TryItProps {
  d: ReturnType<typeof useDictation>;
  card: Card;
  stage: string;
  sp: Fill;
  setText(text: string): void;
}

export function TryIt({ d, card, stage, sp, setText }: TryItProps) {
  const { t } = useT();
  return (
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
  );
}
