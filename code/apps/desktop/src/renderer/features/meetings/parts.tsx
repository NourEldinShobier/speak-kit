import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { Button, Icon, Modal, type ModalProps, Toast } from "@speakkit/ui";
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

export function Confirm({
  title,
  body,
  action,
  cancel,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  action: string;
  /** The safe answer, "Cancel" by default. */ cancel?: string;
  onConfirm(): void;
  onClose(): void;
}) {
  const { t } = useT();
  return (
    <MeetingDialog
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button data-autofocus onClick={onClose}>
            {cancel ?? t("common.cancel")}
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

/** Not document.body: the theme tokens are declared on .lm, so what is drawn outside it has no card, border or shadow. */
const appRoot = () => document.querySelector(".lm") ?? document.body;
const stop = (e: SyntheticEvent) => e.stopPropagation();

/**
 * The questions and dialogs of a list row, drawn over the window instead of inside the row, whose layout and clicks would apply to them.
 * React still passes their events to the row and the list; the ones those act on end here.
 */
export const OverWindow = ({ children }: { children: ReactNode }) =>
  createPortal(
    <div role="presentation" onContextMenu={stop} onKeyDown={stop} onFocus={stop}>
      {children}
    </div>,
    appRoot(),
  );

const TOAST_TONE = { ok: "success", red: "error", orange: "warning" } as const;

export function MeetingToast({
  tone,
  icon,
  title,
  body,
  action,
  onClose,
  timeoutMs,
}: {
  tone: "ok" | "red" | "orange";
  icon: "circle-check" | "alert-circle" | "info-circle";
  title: string;
  body: string;
  action?: { label: string; onClick(): void } | undefined;
  onClose(): void;
  timeoutMs?: number;
}) {
  const { t } = useT();
  const [held, setHeld] = useState({ hover: false, focus: false });
  const paused = held.hover || held.focus;
  const left = useRef(timeoutMs);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (left.current === undefined || paused) return;
    const from = Date.now();
    const timer = setTimeout(() => close.current(), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(0, left.current! - (Date.now() - from));
    };
  }, [paused]);
  // In the app root: the title bar that owns the end toasts dims its content and must not hold them.
  return createPortal(
    <div
      className="lm-toast-slot"
      onMouseEnter={() => setHeld((h) => ({ ...h, hover: true }))}
      onMouseLeave={() => setHeld((h) => ({ ...h, hover: false }))}
      onFocus={() => setHeld((h) => ({ ...h, focus: true }))}
      onBlur={() => setHeld((h) => ({ ...h, focus: false }))}
    >
      <Toast tone={TOAST_TONE[tone]} icon={icon} title={title} action={action} onClose={onClose} closeLabel={t("common.close")}>
        <span dir="auto">{body}</span>
      </Toast>
    </div>,
    appRoot(),
  );
}
