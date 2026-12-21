
export type WizardStep = 0 | 1 | 2;

interface WizardState {
  step: WizardStep;
  /** The browser step was skipped. */
  skipped: boolean;
}

export type WizardAction = { type: "go"; step: WizardStep } | { type: "skip" };

export const initWizard = (step: WizardStep = 0): WizardState => ({ step, skipped: false });

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case "go":
      return { ...state, step: action.step };
    case "skip":
      return { ...state, skipped: true };
    default: {
      const unreachable: never = action;
      return unreachable;
    }
  }
}

export type ConnectPhase = "idle" | "connected";

const RECENT_MS = 60 * 60_000;

/** The extension counts as connected when it called this app within the last hour; an older pairing may be a removed extension. */
export const connectPhase = (lastSeenMs: number | null, now = Date.now()): ConnectPhase => (lastSeenMs && now - lastSeenMs < RECENT_MS ? "connected" : "idle");

export type ModelPhase = "folder" | "failed" | "offline" | "ready" | "downloading" | "starting";

interface ModelInput {
  installed: boolean;
  transferState?: "running" | "paused" | "preparing" | undefined;
  failure?: { kind: string } | undefined;
  viewFailed: boolean;
  online: boolean;
}

/** Where the speech model stands, from what the models service reports. */
export function modelPhase(i: ModelInput): ModelPhase {
  if (i.viewFailed || (i.failure && i.failure.kind === "disk")) return "folder";
  if (i.installed) return "ready";
  if (!i.online) return "offline"; // a failure while offline is the missing connection, not a model problem
  if (i.failure) return "failed";
  return i.transferState ? "downloading" : "starting";
}

/** "about 1 minute" / "about 3 minutes"; undefined when no estimate. */
export const etaMinutes = (seconds: number | undefined): number | undefined => (seconds === undefined ? undefined : Math.max(1, Math.ceil(seconds / 60)));

/** The line shown after the folder dialog: empty when the user cancelled, else the template with the chosen folder. */
export const folderNote = (dir: string | null, template: string): string => (dir ? template.replace("{dir}", dir) : "");
