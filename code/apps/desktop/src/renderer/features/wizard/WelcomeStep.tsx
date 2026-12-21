import { useState } from "react";
import { Banner, Button, Icon, SettingRow } from "@speakkit/ui";
import { SPOKEN_LANGUAGE_LABELS } from "../../../shared/speech-models/config";
import { dictation, useDictation } from "../dictation";
import { useT } from "../../i18n";
import { api } from "../../ui";
import { Foot, Frame } from "./Frame";
import { useMic, type Mic } from "./mic";

const MIC_KEY = { granted: "setup.micAllowed", prompt: "setup.micPrompt", denied: "setup.micDenied", unknown: "setup.micUnknown" } as const satisfies Record<Mic, string>;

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
        <SettingRow
          label={t("setup.language")}
          description={language === "keyboard" ? t("setup.langKeyboard") : undefined}
          control={<span className="sk-card__value">{language ? (SPOKEN_LANGUAGE_LABELS[language] ?? language) : ""}</span>}
        />
        <SettingRow label={t("setup.microphone")} description={t(MIC_KEY[mic])} control={mic === "granted" ? <Icon name="check" size={16} /> : undefined} />
      </div>
    </Frame>
  );
}
