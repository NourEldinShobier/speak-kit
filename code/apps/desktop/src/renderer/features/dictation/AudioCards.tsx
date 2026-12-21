import { useEffect, useState } from "react";
import { Banner, Button, Segmented, Select, SettingRow, SettingsSection, Slider, Toggle } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { dictation, patchDictation, platformName } from "./api";
import { isMac } from "../../../shared/platform";
import { watchMeter } from "./meter-watch";
import { NoticeStrip } from "./NoticeStrip";
import { micLine, OUTPUT_HELP, OUTPUT_OPTIONS } from "./mic-model";

const BARS = 24;
/** Auto means "no saved device". The select cannot hold an empty value, so it is stored as this word and mapped back. */
export const AUTO = "auto";

/** Live input level, drawn only while the page is visible: the microphone is open for the meter and let go when the person leaves. */
export function Meter() {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const off = dictation.onMicLevel(setLevel);
    const stop = watchMeter(dictation, document, window);
    return () => {
      off();
      stop();
    };
  }, []);
  const lit = Math.round(level * BARS);
  return (
    <div className="dict-meter" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
      {Array.from({ length: BARS }, (_, i) => (
        <i key={i} data-on={i < lit || undefined} />
      ))}
    </div>
  );
}

/** Automatic first, then what is plugged in. A saved device that is not plugged in stays listed, so the choice is not lost silently. */
export function micOptions(devices: DictationStatus["devices"], saved: string) {
  const options = [{ value: AUTO, label: "Automatic" }, ...devices.map((d) => ({ value: d.id, label: d.label || "Microphone" }))];
  if (saved && !devices.some((d) => d.id === saved)) options.push({ value: saved, label: "Saved microphone (not connected)" });
  return options;
}

/** How many microphones the system lists, counted without opening any (no getUserMedia: names are hidden and nothing is asked). Recounted on plug and unplug and when the window gains focus. Undefined until counted or while `on` is false. */
function useInputCount(on: boolean): number | undefined {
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
  return (
    <NoticeStrip>
      <Banner tone="warning" title={line.text} action={line.link ? <Button onClick={() => void dictation.openSoundSettings()}>Open privacy settings</Button> : undefined}>
        {s.mic.kind === "blocked" ? (isMac(platformName()) ? "macOS asks before an app may use the microphone. When it is off in System Settings, apps get silence." : "Windows has a microphone privacy switch. When it is off, apps get silence.") : "Check the connection, then try again."}
      </Banner>
    </NoticeStrip>
  );
}

function CaptureRows({ c }: { c: DictationStatus["settings"] }) {
  return (
    <>
      <SettingRow
        label="Skip long pauses"
        description="Cuts the middle out of long pauses before the speech is decoded, which is faster on slow computers. If nothing is heard that way, the whole recording is used."
        control={<Toggle aria-label="Skip long pauses" checked={c.skipPauses} onChange={(skipPauses) => void patchDictation({ skipPauses })} />}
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
    <SettingsSection title="Microphone">
      <SettingRow
        className="lm-row--control"
        label="Microphone"
        description="Automatic uses the system default and never picks a virtual or phone input."
        control={<Select label="Microphone" value={c.microphone || AUTO} onChange={(microphone) => void patchDictation({ microphone: microphone === AUTO ? "" : microphone })} options={options} />}
      />
      <SettingRow className="lm-row--control" label="Input level" description={line.text} control={<Meter />} />
      {line.problem && <MicProblem s={s} line={line} />}
      <SettingRow
        label="Avoid headset microphones"
        description="A Bluetooth headset switches to a call profile when its microphone opens, which makes music and calls sound worse. Speak Kit uses the built-in or a wired microphone instead, unless you pick the headset above."
        control={<Toggle aria-label="Avoid headset microphones" checked={c.avoidBluetooth} onChange={(avoidBluetooth) => void patchDictation({ avoidBluetooth })} />}
      />
      <SettingRow
        label="Keep the microphone ready"
        description="Keeps the microphone open between recordings, so the first word is never cut off. Windows shows its microphone indicator the whole time; macOS shows the orange dot. Off by default: the microphone is released when idle."
        control={<Toggle aria-label="Keep the microphone ready" checked={c.keepReady} onChange={(keepReady) => void patchDictation({ keepReady })} />}
      />
      <CaptureRows c={c} />
    </SettingsSection>
  );
}

export function OutputCard({ s }: { s: DictationStatus }) {
  const c = s.settings;
  return (
    <SettingsSection title="Output">
      <SettingRow
        className="lm-row--control"
        label="After you speak"
        description={OUTPUT_HELP[c.output]}
        control={
          <Segmented
            label="After you speak"
            value={c.output}
            onChange={(output) => void patchDictation({ output: output as typeof c.output })}
            items={OUTPUT_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
          />
        }
      />
      <SettingRow
        label="Space before the text"
        description="Adds a space when the character before the cursor is a letter, a digit or closing punctuation, so the text does not run into what is already there. Nothing is added after a selection or when the field cannot be read."
        control={<Toggle aria-label="Space before the text" checked={c.smartSpacing} onChange={(smartSpacing) => void patchDictation({ smartSpacing })} />}
      />
      {!isMac(platformName()) && (<NoticeStrip>
        <Banner tone="info" role="status">
          Windows does not send keys to a window that runs as administrator. For those the text is copied and you paste it yourself.
        </Banner>
      </NoticeStrip>)}
    </SettingsSection>
  );
}

const INDICATOR_OPTIONS = [
  { value: "bottom", label: "Bottom of the screen" },
  { value: "top", label: "Top of the screen" },
  { value: "off", label: "Hidden" },
];

/** What you see and hear while dictating. */
export function FeedbackCard({ s }: { s: DictationStatus }) {
  const c = s.settings;
  return (
    <SettingsSection title="Feedback">
      <SettingRow
        className="lm-row--control"
        label="Recording indicator"
        description="Where the small recording bar appears, on the screen the pointer is on. Hidden still shows failures that need you."
        control={<Select label="Recording indicator" value={c.indicator} onChange={(indicator) => void patchDictation({ indicator: indicator as typeof c.indicator })} options={INDICATOR_OPTIONS} />}
      />
      <SettingRow
        label="Sounds"
        description="A short tone when a recording starts, stops, is cancelled or fails."
        control={<Toggle aria-label="Sounds" checked={c.sounds.enabled} onChange={(enabled) => void patchDictation({ sounds: { ...c.sounds, enabled } })} />}
      />
      {c.sounds.enabled && (
        <SettingRow
          className="lm-row--control"
          label="Volume"
          description={c.sounds.volume === 0 ? "Volume 0 plays nothing." : `${c.sounds.volume} percent`}
          control={<Slider min={0} max={100} step={5} defaultValue={c.sounds.volume} aria-label="Volume" onCommit={(volume) => void patchDictation({ sounds: { ...c.sounds, volume } })} />}
        />
      )}
    </SettingsSection>
  );
}
