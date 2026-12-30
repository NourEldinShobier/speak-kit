import { useEffect, useRef, useState } from "react";
import type { AppState, UiEvent } from "../../../shared/ipc";
import type { SystemDialogEvent } from "../../../shared/system-dialog";
import { Banner } from "@speakkit/ui";
import { toDesktopError } from "../../../shared/errors";
import { errorText } from "../../../shared/error-text";
import { api } from "../../ui";
import { SystemDialog, systemDialogFor, systemDialogFromEvent, type SystemDialogActions } from "./SystemDialogs";

/**
 * Opens the system dialogs: the update download that failed its checksum (from the update state) and the K3, K4, K6 and K10 events main sends
 * (disk full, model checksum, microphone blocked, repair progress). Every button calls a real host action.
 */
export function SystemDialogHost({ s, onOpenVoices, onOpenStorage }: { s: AppState; onOpenVoices(): void; onOpenStorage(): void }) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [ev, setEv] = useState<SystemDialogEvent | null>(null);
  const [actionError, setActionError] = useState("");
  // The repair the person sent to the background: its running events must not reopen the modal.
  const background = useRef<string | null>(null);
  const u = s.update;
  const code = u.kind === "error" && u.phase === "download" ? u.error.code : null;
  // A rebuilt state keeps the dismissal; a new check clears it, so the next failed download opens the dialog again.
  useEffect(() => {
    if (code === null) setDismissed(null);
  }, [code]);
  useEffect(
    () =>
      api.onUi((e: UiEvent) => {
        if (e.type !== "system-dialog") return;
        const d = e.dialog;
        if (d.kind !== "model-repair-progress") return setEv(d);
        if (d.state === "running") {
          if (d.doneBytes === 0 && d.secondsLeft === null) background.current = null; // a new repair starts
          if (background.current !== d.modelId) setEv(d);
          return;
        }
        if (background.current === d.modelId) background.current = null;
        setEv((p) => (p?.kind === "model-repair-progress" ? null : p));
      }),
    [],
  );
  const updateState = u.kind === "error" && code !== null && dismissed !== code ? systemDialogFor(u.error) : null;
  const evState = ev ? systemDialogFromEvent(ev) : null;
  const state = evState ?? updateState;
  const dismiss = () => {
    if (evState) setEv(null);
    else setDismissed(code);
  };
  const close = () => {
    if (ev?.kind === "model-repair-progress") background.current = ev.modelId;
    dismiss();
  };
  /** A host action that was refused shows its reason; nothing is swallowed. */
  const failed = (e: unknown) => setActionError(errorText(toDesktopError(e)));
  const modelId = ev && "modelId" in ev ? ev.modelId : null;
  const actions: SystemDialogActions = {
    onClose: close,
    repair: () => {
      setActionError("");
      if (modelId) void api.repairModel(modelId).catch(failed);
      else {
        void api.updateAction("check").catch(failed);
        close();
      }
    },
    cancelRepair: () => {
      if (modelId) void api.cancelRepair(modelId).catch(failed);
      dismiss();
    },
    openVoices: () => {
      close();
      onOpenVoices();
    },
    uploadFile: () => {
      close();
      onOpenVoices();
    },
    manageStorage: () => {
      close();
      onOpenStorage();
    },
    chooseFolder: () => {
      // A refused folder keeps the dialog open with the reason; a chosen one closes it.
      void api.chooseModelsFolder().then((dir) => {
        if (dir) close();
      }, failed);
    },
    openWindowsSettings: () => {
      close();
      void api.openSystemSettings("microphone").catch(failed);
    },
  };
  return (
    <>
      <SystemDialog state={state} actions={actions} />
      {actionError && (
        <Banner tone="error" title={actionError}>
          {actionError}
        </Banner>
      )}
    </>
  );
}
