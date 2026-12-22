import { createPortal } from "react-dom";
import { Button, Icon, IconButton, Modal, type ModalProps } from "@speakkit/ui";
import type { ReactNode } from "react";
import type { PerTrack } from "../../../shared/meetings/contract";
import { useT } from "../../i18n";
import "./meetings.css";

const BLOCKS = 24;
/** RMS (0 to 1) to lit blocks, on a -50 dB to 0 dB scale so speech fills about half. */
export const litBlocks = (rms: number) => Math.max(0, Math.min(BLOCKS, Math.round(((20 * Math.log10(rms || 1e-6) + 50) / 50) * BLOCKS)));

export function LevelMeters({ levels, devices }: { levels: PerTrack<number>; devices?: Partial<PerTrack<string>> | undefined }) {
  const { t } = useT();
  return (
    <div className="meet-meters">
      {(["you", "others"] as const).map((track) => {
        const label = t(track === "you" ? "meet.you" : "meet.computer");
        const lit = litBlocks(levels[track]);
        return (
          <div key={track}>
            <div className="meet-meters__head">
              <Icon name={track === "you" ? "microphone" : "volume"} size={16} />
              <strong>{label}</strong>
              <span dir="auto">{devices?.[track]}</span>
            </div>
            <div className="meet-meters__bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={BLOCKS} aria-valuenow={lit}>
              {Array.from({ length: BLOCKS }, (_, i) => (
                <i key={i} data-on={i < lit || undefined} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The plain dialog of the frames: title, body, right-aligned buttons; no icon tile and no grey well. */
export const MeetingDialog = (p: Omit<ModalProps, "className" | "width">) => <Modal {...p} width={384} className="meet-dialog" />;

export function Confirm({ title, body, action, onConfirm, onClose }: { title: string; body: string; action: string; onConfirm(): void; onClose(): void }) {
  const { t } = useT();
  return (
    <MeetingDialog
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button data-autofocus onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {action}
          </Button>
        </>
      }
    >
      <p>{body}</p>
    </MeetingDialog>
  );
}

export function MeetingToast({ tone, icon, title, body, action, onClose }: { tone: "ok" | "red" | "orange"; icon: "circle-check" | "alert-circle" | "info-circle"; title: string; body: string; action?: ReactNode; onClose(): void }) {
  const { t } = useT();
  // In document.body: the title bar that owns the end toasts dims its content and must not hold them.
  return createPortal(
    <div className="meet-toast" role={tone === "red" ? "alert" : "status"}>
      <span className={`meet-toast__tile meet-toast__tile--${tone}`}>
        <Icon name={icon} size={16} />
      </span>
      <div className="meet-toast__text">
        <strong>{title}</strong>
        <span dir="auto">{body}</span>
      </div>
      {action}
      <IconButton name="x" variant="ghost" size={28} label={t("common.close")} onClick={onClose} />
    </div>,
    document.body,
  );
}
