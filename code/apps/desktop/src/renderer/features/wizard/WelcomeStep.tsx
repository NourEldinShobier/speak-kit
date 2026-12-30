import { Banner, Button } from "@speakkit/ui";
import { dictation, patchDictation, useDictation } from "../dictation";
import { useT } from "../../i18n";
import { Foot, Frame } from "./Frame";
import { LanguageSelect } from "./LanguageSelect";
import { micCopy, useMic, useMicLevel, type Mic } from "./mic";
import { MacPermissions } from "./MacPermissions";
import { MoveToApplications, SecureInputNote } from "../dictation/MacNotices";
import { usePermissions } from "../dictation/usePermissions";

const MIC_KEY = {
  granted: "setup.micAllowed",
  checking: "setup.micChecking",
  none: "setup.micNone",
  silent: "setup.micSilentRow",
  prompt: "setup.micPrompt",
  busy: "setup.micBusyRow",
  denied: "setup.micDenied",
  unknown: "setup.micUnknown",
} as const satisfies Record<Mic, string>;

function micTile(mic: Mic) {
  if (mic === "granted") return "sk-tile--green";
  return mic === "checking" ? "sk-tile--blue" : "sk-tile--amber";
}

function TileIcon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Meter({ levels, flat }: { levels: number[]; flat: boolean }) {
  return (
    <span className={`sk-meter${flat ? " is-flat" : ""}`} aria-hidden="true">
      {levels.map((l, i) => (
        <i key={i} style={{ height: `${4 + Math.round(l * 16)}px` }} />
      ))}
    </span>
  );
}

/** Says what is wrong with the microphone, with the action that can put it right. */
function MicBanner({ mic, copy, onCheckAgain }: { mic: Mic; copy: ReturnType<typeof micCopy>; onCheckAgain(): void }) {
  const { t } = useT();
  const again = <Button onClick={onCheckAgain}>{t("setup.checkAgain")}</Button>;
  return (
    <>
      {mic === "denied" && (
        <Banner tone="error" title={t("setup.micBlockedTitle")} action={<Button onClick={() => void dictation.openMicrophoneSettings()}>{t("setup.openSettings")}</Button>}>
          {t(copy.blockedBody)}
        </Banner>
      )}
      {mic === "prompt" && copy.canAsk && (
        <Banner
          tone="info"
          title={t("setup.micAskTitle")}
          action={
            <Button variant="primary" onClick={() => void window.speakkitPermissions?.request("microphone")}>
              {t("setup.allow")}
            </Button>
          }
        >
          {t("setup.micAskBody")}
        </Banner>
      )}
      {mic === "busy" && (
        <Banner tone="warning" title={t("setup.micBusyTitle")} action={again}>
          {t("setup.micBusyBody")}
        </Banner>
      )}
      {mic === "none" && (
        <Banner tone="warning" title={t("setup.micNoneTitle")} action={again}>
          {t("setup.micNoneBody")}
        </Banner>
      )}
      {mic === "silent" && (
        <Banner tone="warning" title={t("setup.micSilentTitle")} action={again}>
          {t("setup.micSilentBody")}
        </Banner>
      )}
    </>
  );
}

function MicRow({ mic, copy, levels }: { mic: Mic; copy: ReturnType<typeof micCopy>; levels: number[] }) {
  const { t } = useT();
  return (
    <div className="sk-row">
      <span className={`sk-tile ${micTile(mic)}`}>
        <TileIcon d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5 11a7 7 0 0 0 14 0M12 18v3" />
      </span>
      <div className="sk-row__text">
        <strong>{t("setup.microphone")}</strong>
        <span>{t(mic === "denied" ? copy.denied : MIC_KEY[mic])}</span>
      </div>
      {(mic === "granted" || mic === "silent") && <Meter levels={levels} flat={mic === "silent"} />}
      {mic === "checking" && <span className="sk-chip-tag sk-chip-tag--blue">{t("setup.checking")}</span>}
    </div>
  );
}

/** Welcome: the hero, the two things setup depends on (language and microphone, with a live level), and Continue. */
export function WelcomeStep({ onNext }: { onNext(): void }) {
  const { t } = useT();
  const micState = useMic();
  const level = useMicLevel(micState === "granted");
  const copy = micCopy(usePermissions()?.platform);
  const mic: Mic = micState === "granted" && level.silent ? "silent" : micState;
  const d = useDictation();
  const language = d?.settings.language;
  const checkAgain = () => {
    level.recheck();
    window.dispatchEvent(new Event("focus")); // useMic reads again on focus
  };
  return (
    <Frame
      at={0}
      title={t("setup.welcomeTitle")}
      sub={t("setup.welcomeSub")}
      foot={
        <Foot>
          <Button variant="primary" size="lg" onClick={onNext}>
            {t("setup.continue")}
          </Button>
        </Foot>
      }
    >
      <MicBanner mic={mic} copy={copy} onCheckAgain={checkAgain} />
      <MoveToApplications />
      <SecureInputNote />
      <MacPermissions hotkeyFailed={d?.hotkeyFailed === true} />
      <div className="lm-card sk-card">
        <div className="sk-row">
          <span className="sk-tile sk-tile--blue">
            <TileIcon d="M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9" />
          </span>
          <div className="sk-row__text">
            <strong>{t("setup.language")}</strong>
            <span>{t("setup.langKeyboard")}</span>
          </div>
          {language && <LanguageSelect value={language} onChange={(l) => void patchDictation({ language: l as typeof language })} />}
        </div>
        <MicRow mic={mic} copy={copy} levels={level.levels} />
      </div>
    </Frame>
  );
}
