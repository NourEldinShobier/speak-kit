import { report } from "../../log-forward";
import { useReducer, useState } from "react";
import type { AppState } from "../../../shared/ipc";
import { change } from "../../change";
import { BrowserStep } from "./BrowserStep";
import { initWizard, wizardReducer, type WizardStep } from "./model";
import { ResumeStep } from "./ResumeStep";
import { SpeechModelStep } from "./SpeechModelStep";
import { WelcomeStep } from "./WelcomeStep";

/** First-run setup: Welcome, Speech model, Browser. Closing the window keeps the step, so setup opens again where it stopped. */
export function Wizard({ s }: { s: AppState }) {
  const [st, dispatch] = useReducer(wizardReducer, s.config.setupStep as WizardStep, initWizard);
  // Only a window that opened past the first step is a resumed one.
  const [resuming, setResuming] = useState(s.config.setupStep > 0);
  const go = (step: WizardStep) => {
    change({ setupStep: step }).catch((e: unknown) => report("error", e, { source: "save of the setup step" }));
    dispatch({ type: "go", step });
  };
  if (resuming) return <ResumeStep s={s} at={st.step} onBack={() => (go(0), setResuming(false))} onContinue={() => setResuming(false)} onTry={() => (go(1), setResuming(false))} />;
  switch (st.step) {
    case 0:
      return <WelcomeStep onNext={() => go(1)} />;
    case 1:
      return <SpeechModelStep onBack={() => go(0)} onNext={() => go(2)} />;
    case 2:
      return <BrowserStep s={s} onBack={() => go(1)} />;
    default: {
      const unreachable: never = st.step;
      return unreachable;
    }
  }
}
