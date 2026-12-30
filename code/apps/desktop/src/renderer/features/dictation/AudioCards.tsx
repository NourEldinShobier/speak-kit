import { useEffect, useState } from "react";
import { Banner, Button, Segmented, Select, SettingRow, SettingsSection, Toggle } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { dictation, patchDictation, platformName } from "./api";
import { useT } from "../../i18n";
import { at } from "../../../shared/i18n";
import { isMac } from "../../../shared/platform";
import { watchMeter } from "./meter-watch";
import { NoticeStrip } from "./NoticeStrip";
import { micLine, OUTPUT_HELP, OUTPUT_OPTIONS } from "./mic-model";

const BARS = 24;
/** Auto means "no saved device". The select cannot hold an empty value, so it is stored as this word and mapped back. */
export const AUTO = "auto";

/** Live input level, drawn only while the page is visible: the microphone is open for the meter and let go when the person leaves. */
export function Meter({ bars = BARS }: { bars?: number }) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const off = dictation.onMicLevel(setLevel);
    const stop = watchMeter(dictation, document, window);
    return () => {
      off();
      stop();
    };
  }, []);
  const lit = Math.round(level * bars);
  return (
    <div className="dict-meter" role="meter" aria-label={at("au.micLevel")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
      {Array.from({ length: bars }, (_, i) => (
        <i key={i} data-on={i < lit || undefined} />
      ))}
    </div>
  );
}

/** Automatic first, then what is plugged in. A saved device that is not plugged in stays listed, so the choice is not lost silently. */
export function micOptions(devices: DictationStatus["devices"], saved: string) {
  const options = [{ value: AUTO, label: at("dp.automatic") }, ...devices.map((d) => ({ value: d.id, label: d.label || at("au.mic") }))];
  if (saved && !devices.some((d) => d.id === saved)) options.push({ value: saved, label: at("au.savedMic") });
  return options;
}

/** How many microphones the system lists, counted without opening any (no getUserMedia: names are hidden and nothing is asked). Recounted on plug and unplug and when the window gains focus. Undefined until counted or while `on` is false. */
export function useInputCount(on: boolean): number | undefined {
  const [n, setN] = useState<number>();
  useEffect(() => {
    if (!on) return;
    const count = () =>
      void navigator.mediaDevices
        .enumerateDevices()
        .then((d) => setN(d.filter((x) => x.kind === "audioinput").length))
        .catch(() => setN(undefined));
    count();
    navigator.mediaDevices.addEventListener("devicechange", count);
    window.addEventListener("focus", count);
    return () => {
      navigator.mediaDevices.removeEventListener("devicechange", count);
      window.removeEventListener("focus", count);
    };
  }, [on]);
  return on ? n : undefined;
}

function MicProblem({ s, line }: { s: DictationStatus; line: ReturnType<typeof micLine> }) {
  const { t } = useT();
  return (
    <NoticeStrip>
      <Banner tone="warning" title={line.text} action={line.link ? <Button onClick={() => void dictation.openSoundSettings()}>{t("au.openPrivacy")}</Button> : undefined}>
        {s.mic.kind === "blocked" ? t(isMac(platformName()) ? "dictation.micBlockedMac" : "dictation.micBlockedWin") : t("dictation.micCheck")}
      </Banner>
    </NoticeStrip>
  );
}

function CaptureRows({ c }: { c: DictationStatus["settings"] }) {
  return (
    <>
      <SettingRow
        label={at("au.skipPauses")}
        description={at("au.skipPausesSub")}
        control={<Toggle aria-label={at("au.skipPauses")} checked={c.skipPauses} onChange={(skipPauses) => void patchDictation({ skipPauses })} />}
      />
    </>
  );
}

export function MicrophoneCard({ s }: { s: DictationStatus }) {
  const c = s.settings;
  useEffect(() => {
    void dictation.micDevices();
    // A microphone plugged in while the page is in the background shows up when the person comes back.
    const again = () => void dictation.micDevices();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [s.enabled]);
  const inputs = useInputCount(!s.enabled);
  const line = micLine(s.mic, true, s.enabled ? undefined : { inputs });
  const options = micOptions(s.devices, c.microphone);
  return (
    <SettingsSection title={at("au.mic")}>
      <SettingRow
        className="lm-row--control"
        label={at("au.mic")}
        description={at("au.micSub")}
        control={<Select label={at("au.mic")} value={c.microphone || AUTO} onChange={(microphone) => void patchDictation({ microphone: microphone === AUTO ? "" : microphone })} options={options} />}
      />
      <SettingRow className="lm-row--control" label={at("dp.level")} description={line.text} control={s.enabled ? <Meter /> : null} />
      {line.problem && <MicProblem s={s} line={line} />}
      <SettingRow
        label={at("au.avoidBt")}
        description={at("au.avoidBtSub")}
        control={<Toggle aria-label={at("au.avoidBt")} checked={c.avoidBluetooth} onChange={(avoidBluetooth) => void patchDictation({ avoidBluetooth })} />}
      />
      <CaptureRows c={c} />
    </SettingsSection>
  );
}

export function OutputCard({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const c = s.settings;
  return (
    <SettingsSection title={t("au.output")}>
      <SettingRow
        className="lm-row--control"
        label={t("dp.after")}
        description={t(OUTPUT_HELP[c.output])}
        control={
          <Segmented
            label={t("dp.after")}
            value={c.output}
            onChange={(output) => void patchDictation({ output: output as typeof c.output })}
            items={OUTPUT_OPTIONS.map((o) => ({ id: o.id, label: t(o.label) }))}
          />
        }
      />
      <SettingRow
        label={t("au.space")}
        description={t("au.spaceSub")}
        control={<Toggle aria-label={t("au.space")} checked={c.smartSpacing} onChange={(smartSpacing) => void patchDictation({ smartSpacing })} />}
      />
      <NoticeStrip>
        <Banner tone="info" role="status">
          {t(isMac(platformName()) ? "dictation.secureMac" : "dictation.secureWin")}
        </Banner>
      </NoticeStrip>
    </SettingsSection>
  );
}

const INDICATOR_OPTIONS = [
  { value: "bottom", label: "dp.indBottom" },
  { value: "top", label: "dp.indTop" },
  { value: "off", label: "dp.indOff" },
] as const;

/** What you see and hear while dictating. */
export function FeedbackCard({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const c = s.settings;
  return (
    <SettingsSection title={t("au.feedback")}>
      <SettingRow
        className="lm-row--control"
        label={t("au.indicator")}
        description={t("au.indicatorSub")}
        control={
          <Select
            label={t("au.indicator")}
            value={c.indicator}
            onChange={(indicator) => void patchDictation({ indicator: indicator as typeof c.indicator })}
            options={INDICATOR_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
          />
        }
      />
    </SettingsSection>
  );
}
