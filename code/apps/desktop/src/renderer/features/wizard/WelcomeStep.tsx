import { useState } from "react";
import { Banner, Button, Icon } from "@speakkit/ui";
import { dictation, patchDictation, useDictation } from "../dictation";
import { useT } from "../../i18n";
import { api } from "../../ui";
import { Foot, Frame } from "./Frame";
import { LanguageSelect } from "./LanguageSelect";
import { useMic, type Mic } from "./mic";

const MIC_KEY = { granted: "setup.micAllowed", checking: "setup.micChecking", none: "setup.micNone", silent: "setup.micSilent", prompt: "setup.micPrompt", denied: "setup.micDenied", unknown: "setup.micUnknown" } as const satisfies Record<Mic, string>;

function TileIcon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** Welcome: the hero, the two things setup depends on (language and microphone), and the start of the model download. */
export function WelcomeStep({ onNext }: { onNext(): void }) {
  const { t } = useT();
  const mic = useMic();
  const d = useDictation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const language = d?.settings.language;
  const start = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await api.downloadModel();
      onNext();
    } catch (e) {
      console.error("model download did not start", e);
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <Frame
      at={0}
      title={t("setup.welcomeTitle")}
      sub={t("setup.welcomeSub")}
      foot={
        <Foot>
          <Button variant="primary" size="lg" disabled={busy} onClick={() => void start()}>
            {t("setup.continue")}
          </Button>
        </Foot>
      }
    >
      {failed && <Banner tone="error">{t("setup.startFailed")}</Banner>}
      {mic === "denied" && (
        <Banner
          tone="error"
          title={t("setup.micBlockedTitle")}
          action={<Button onClick={() => void dictation.openMicrophoneSettings()}>{t("setup.openSettings")}</Button>}
        >
          {t("setup.micBlockedBody")}
        </Banner>
      )}
      <div className="lm-card sk-card">
        <div className="sk-row">
          <span className="sk-tile sk-tile--blue"><TileIcon d="M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9" /></span>
          <div className="sk-row__text">
            <strong>{t("setup.language")}</strong>
            <span>{t("setup.langKeyboard")}</span>
          </div>
          {language && <LanguageSelect value={language} onChange={(l) => void patchDictation({ language: l as typeof language })} />}
        </div>
        <div className="sk-row">
          <span className="sk-tile sk-tile--amber"><TileIcon d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5 11a7 7 0 0 0 14 0M12 18v3" /></span>
          <div className="sk-row__text">
            <strong>{t("setup.microphone")}</strong>
            <span>{t(MIC_KEY[mic])}</span>
          </div>
          {mic === "granted" && <Icon name="check" size={16} />}
        </div>
      </div>
    </Frame>
  );
}
