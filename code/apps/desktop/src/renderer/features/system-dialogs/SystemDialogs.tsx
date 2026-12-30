import { Button, Icon, Modal, ProgressBar } from "@speakkit/ui";
import type { DesktopError } from "../../../shared/errors";
import type { SystemDialogEvent } from "../../../shared/system-dialog";
import { useT } from "../../i18n";

/** What a system dialog shows. Every value comes from the caller's real state; nothing here is a sample. */
export type SystemDialogState =
  | { kind: "low-disk"; model: string; need: string; free: string; drive: string }
  | { kind: "checksum"; what: "update" | "voice"; expected?: string; got?: string }
  | { kind: "mic-blocked" }
  | { kind: "repairing"; model: string; done: string; total: string; percent: number; secondsLeft?: number };

export interface SystemDialogActions {
  onClose(): void;
  manageStorage(): void;
  chooseFolder(): void;
  openVoices(): void;
  repair(): void;
  uploadFile(): void;
  openWindowsSettings(): void;
  cancelRepair(): void;
}

/** The dialog an AppError code opens, or null when the code has none. A bad update download is the checksum case today. */
export function systemDialogFor(e: DesktopError): SystemDialogState | null {
  return e.code === "update-checksum" ? { kind: "checksum", what: "update" } : null;
}

/** 1.1 GB or 205 MB: the size as the dialogs say it. */
export function sizeText(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

/** The dialog a main-process event opens; a finished or failed repair opens none (a failure sends its own event). */
export function systemDialogFromEvent(e: SystemDialogEvent): SystemDialogState | null {
  switch (e.kind) {
    case "disk-full":
      return { kind: "low-disk", model: e.model, need: sizeText(e.needBytes), free: sizeText(e.freeBytes), drive: e.drive };
    case "model-checksum":
      return { kind: "checksum", what: "voice", ...(e.expected && e.got ? { expected: e.expected, got: e.got } : {}) };
    case "mic-blocked":
      return { kind: "mic-blocked" };
    case "model-repair-progress":
      if (e.state !== "running") return null;
      return {
        kind: "repairing",
        model: e.model,
        done: sizeText(e.doneBytes),
        total: sizeText(e.totalBytes),
        percent: Math.round((e.doneBytes / Math.max(1, e.totalBytes)) * 100),
        ...(e.secondsLeft === null ? {} : { secondsLeft: Math.round(e.secondsLeft) }),
      };
  }
}

type Words = ReturnType<typeof useT>["t"];

/** A 64-character hash as 3f9a...c1d2; the full value stays in the title. */
const shortHash = (h: string) => (h.length > 12 ? `${h.slice(0, 4)}...${h.slice(-4)}` : h);

const KEEP_FOCUS = { "data-autofocus": true } as const;

type LowDiskProps = { state: Extract<SystemDialogState, { kind: "low-disk" }>; actions: SystemDialogActions };

function lowDisk(t: Words, { state, actions }: LowDiskProps) {
  const close = actions.onClose;
  return (
    <Modal
      open
      onClose={close}
      title={t("sys.diskTitle")}
      sub={t("sys.diskBody", { model: state.model, need: state.need, drive: state.drive, free: state.free })}
      width={480}
      icon={<Icon name="database" size={20} />}
      footer={
        <>
          <Button onClick={actions.manageStorage}>{t("sys.manageStorage")}</Button>
          <Button variant="primary" {...KEEP_FOCUS} onClick={actions.chooseFolder}>
            {t("sys.chooseFolder")}
          </Button>
        </>
      }
    />
  );
}

type ChecksumProps = { state: Extract<SystemDialogState, { kind: "checksum" }>; actions: SystemDialogActions };

function checksum(t: Words, { state, actions }: ChecksumProps) {
  const close = actions.onClose;
  const what = t(state.what === "update" ? "sys.whatUpdate" : "sys.whatVoice");
  const detail = state.expected && state.got ? t("sys.sumDetail", { what, expected: shortHash(state.expected), got: shortHash(state.got) }) : null;
  return (
    <Modal
      open
      onClose={close}
      title={t(state.what === "update" ? "sys.sumTitleUpdate" : "sys.sumTitle")}
      sub={t("sys.sumBody", { what })}
      width={480}
      icon={<Icon name="shield" size={20} />}
      iconTone="red"
      footer={
        <>
          {state.what === "voice" ? <Button onClick={actions.openVoices}>{t("sys.openVoices")}</Button> : null}
          <Button variant="primary" {...KEEP_FOCUS} onClick={actions.repair}>
            {t("sys.repair")}
          </Button>
        </>
      }
    >
      {detail ? (
        <dl className="sk-detail">
          <div>
            <dt>{t("sys.details")}</dt>
            <dd title={t("sys.sumDetail", { what, expected: state.expected ?? "", got: state.got ?? "" })}>{detail}</dd>
          </div>
        </dl>
      ) : null}
    </Modal>
  );
}

function micBlocked(t: Words, actions: SystemDialogActions) {
  const close = actions.onClose;
  return (
    <Modal
      open
      onClose={close}
      title={t("sys.micTitle")}
      sub={t("sys.micBody")}
      width={480}
      icon={<Icon name="microphone" size={20} />}
      footer={
        <>
          <Button onClick={actions.uploadFile}>{t("sys.uploadFile")}</Button>
          <Button variant="primary" {...KEEP_FOCUS} onClick={actions.openWindowsSettings}>
            {t("sys.openWinSettings")}
          </Button>
        </>
      }
    />
  );
}

type RepairingProps = { state: Extract<SystemDialogState, { kind: "repairing" }>; actions: SystemDialogActions };

function repairing(t: Words, { state, actions }: RepairingProps) {
  const close = actions.onClose;
  return (
    <Modal
      open
      onClose={close}
      title={t("sys.repairTitle", { model: state.model })}
      sub={t("sys.repairBody")}
      width={480}
      icon={<Icon name="shield" size={20} />}
      iconTone="red"
      footer={
        <>
          <Button onClick={actions.cancelRepair}>{t("common.cancel")}</Button>
          <Button variant="primary" {...KEEP_FOCUS} onClick={close}>
            {t("sys.runBg")}
          </Button>
        </>
      }
      hint={state.secondsLeft === undefined ? t("sys.repairEstimating") : t("sys.repairLeft", { s: state.secondsLeft })}
    >
      <div className="sk-detail" data-testid="repair-progress">
        <div>
          <span>{t("sys.repairOf", { done: state.done, total: state.total })}</span>
          <span className="sk-detail__pct">{state.percent}%</span>
        </div>
        <ProgressBar block thin value={state.percent} label={t("sys.repairTitle", { model: state.model })} />
      </div>
    </Modal>
  );
}

export function SystemDialog({ state, actions }: { state: SystemDialogState | null; actions: SystemDialogActions }) {
  const { t } = useT();
  if (!state) return null;
  switch (state.kind) {
    case "low-disk":
      return lowDisk(t, { state, actions });
    case "checksum":
      return checksum(t, { state, actions });
    case "mic-blocked":
      return micBlocked(t, actions);
    case "repairing":
      return repairing(t, { state, actions });
  }
}
