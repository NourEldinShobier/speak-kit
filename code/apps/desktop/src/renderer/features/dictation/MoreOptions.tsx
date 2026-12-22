import { useState } from "react";
import { Button, Icon, Segmented, Select, SettingRow, Slider, Toggle } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { useT, type Translator } from "../../i18n";
import { AppStylesDialog } from "../app-styles";
import { SpeechModelsSection } from "../engines";
import { TidyingRow } from "../tidying";
import { Cleanup, cleanupRows } from "../vocabulary";
import { patchDictation } from "./api";
import { FeedbackCard, Meter, MicrophoneCard, OutputCard } from "./AudioCards";
import { OtherAudioCard } from "./OtherAudioCard";
import { ShortcutsSections } from "./ShortcutsSection";
import { SpeechQuality } from "./SpeechQuality";

const DUCK = [
  { value: "nothing", label: "Do nothing" },
  { value: "lower", label: "Lower the volume" },
  { value: "mute", label: "Mute" },
  { value: "pause", label: "Pause playback" },
];

type Id = Parameters<Translator["t"]>[0];

function Switch({ label, sub, checked, onChange }: { label: Id; sub: Id; checked: boolean; onChange(on: boolean): void }) {
  const { t } = useT();
  return <SettingRow label={t(label)} description={t(sub)} control={<Toggle aria-label={t(label)} checked={checked} onChange={onChange} />} />;
}

/** The frame's rows: writer, quality, per-app styles, other sound, recordings and hold only. */
function FrameRows({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const c = s.settings;
  const [apps, setApps] = useState(false);
  return (
    <>
      <TidyingRow className="lm-row--control" />
      <SpeechQuality s={s} />
      <SettingRow
        className="lm-row--control"
        label={t("dp.appStyles")}
        description={t("dp.appStylesSub")}
        control={
          <Button aria-haspopup="dialog" onClick={() => setApps(true)}>
            {t("dp.chooseApps")}
          </Button>
        }
      />
      <Switch label="dp.lower" sub="dp.lowerSub" checked={c.duckAudio !== "nothing"} onChange={(on) => void patchDictation({ duckAudio: on ? "lower" : "nothing" })} />
      <Switch label="dp.keepRec" sub="dp.keepRecSub" checked={c.keepRecordings} onChange={(keepRecordings) => void patchDictation({ keepRecordings })} />
      <Switch label="dp.holdKey" sub="dp.holdOnlySub" checked={c.mode === "hold-only"} onChange={(on) => void patchDictation({ mode: on ? "hold-only" : "tap-or-hold" })} />
      {apps && <AppStylesDialog s={s} onClose={() => setApps(false)} />}
    </>
  );
}

/** Working settings the frame does not draw; kept here so none is lost. */
function ExtraRows({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const c = s.settings;
  const rows = cleanupRows(c.language).filter((r) => !r.unavailable);
  return (
    <>
      <SettingRow
        className="lm-row--control"
        label={t("dp.after")}
        control={
          <Segmented
            label={t("dp.after")}
            value={c.output === "copy" ? "copy" : "paste"}
            onChange={(v) => void patchDictation({ output: v === "copy" ? "copy" : c.output === "keep" ? "keep" : "restore" })}
            items={[
              { id: "paste", label: t("dp.paste") },
              { id: "copy", label: t("dp.onlyCopy") },
            ]}
          />
        }
      />
      <Switch label="dp.tidy" sub="dp.tidyHint" checked={rows.some((r) => c.cleanup[r.key])} onChange={(on) => void patchDictation({ cleanup: { ...c.cleanup, ...Object.fromEntries(rows.map((r) => [r.key, on])) } })} />
      <Switch label="dp.sounds" sub="dp.soundsHint" checked={c.sounds.enabled} onChange={(enabled) => void patchDictation({ sounds: { ...c.sounds, enabled } })} />
      {c.sounds.enabled && (
        <SettingRow
          className="lm-row--control"
          label={t("dp.soundVolume")}
          description={t("dp.soundVolumeSub")}
          control={<Slider min={0} max={100} step={5} defaultValue={c.sounds.volume} aria-label={t("dp.soundVolume")} onCommit={(volume) => void patchDictation({ sounds: { ...c.sounds, volume } })} />}
        />
      )}
      <SettingRow className="lm-row--control" label={t("dp.music")} control={<Select label={t("dp.music")} value={c.duckAudio} onChange={(duckAudio) => void patchDictation({ duckAudio: duckAudio as typeof c.duckAudio })} options={DUCK} />} />
      <Switch label="dp.noStop" sub="dp.noStopSub" checked={c.cleanup.stripFinalStop} onChange={(stripFinalStop) => void patchDictation({ cleanup: { ...c.cleanup, stripFinalStop } })} />
      <Switch label="dp.micOpen" sub="dp.micOpenSub" checked={c.keepReady} onChange={(keepReady) => void patchDictation({ keepReady })} />
      {c.enabled && <SettingRow className="lm-row--control" label={t("dp.level")} control={<Meter bars={10} />} />}
    </>
  );
}

interface Props {
  s: DictationStatus;
  open: boolean;
  setOpen(on: boolean): void;
  dev: boolean;
  setDev(on: boolean): void;
  openHistory(): void;
}

export function MoreOptions({ s, open, setOpen, dev, setDev, openHistory }: Props) {
  const { t } = useT();
  return (
    <>
      <div className="lm-card dp-rows">
        <button type="button" className="dp-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="dp-more__title">{t("dp.more")}</span>
          <span className="dp-more__hint">{open ? "" : t("dp.moreSub")}</span>
          <Icon name={open ? "chevron-up" : "chevron-down"} size={16} />
        </button>
        {open && (
          <>
            <FrameRows s={s} />
            <ExtraRows s={s} />
            <SettingRow className="lm-row--control" label={t("dp.historyKept", { n: s.historyCount })} control={<Button onClick={openHistory}>{t("dp.viewHistory")}</Button>} />
            <SettingRow
              className="lm-row--control"
              label={t("dp.developer")}
              description={t("dp.developerSub")}
              control={
                <Button aria-expanded={dev} onClick={() => setDev(!dev)}>
                  {t(dev ? "dp.hide" : "dp.open")}
                </Button>
              }
            />
          </>
        )}
      </div>
      {open && dev && (
        <div className="dp-more__dev">
          <ShortcutsSections s={s} />
          <MicrophoneCard s={s} />
          <OutputCard s={s} />
          <FeedbackCard s={s} />
          <OtherAudioCard s={s} />
          <Cleanup s={s} />
          <SpeechModelsSection />
        </div>
      )}
    </>
  );
}
