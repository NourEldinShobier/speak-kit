import { useId, useState, type ReactNode } from "react";
import { Button, Icon, Modal, Segmented, Select, SettingRow, Slider, Toggle } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { useT, type Translator } from "../../i18n";
import { AppStylesDialog } from "../app-styles";
import { SpeechModelsSection } from "../engines";
import { SpeechRow, TidyingRow } from "../tidying";
import { Cleanup } from "../vocabulary";
import { patchDictation, platformName } from "./api";
import { FeedbackCard, Meter, MicrophoneCard, OutputCard } from "./AudioCards";
import { HotkeyRecorder } from "./HotkeyRecorder";
import { OtherAudioCard } from "./OtherAudioCard";
import { SecondLanguageRow } from "./SecondLanguageRow";
import { ShortcutsSections, useAdvancedConfirm } from "./ShortcutsSection";
import { SpeechQuality } from "./SpeechQuality";

const DUCK = [
  { value: "nothing", label: "dp.duckNothing" },
  { value: "lower", label: "dp.duckLower" },
  { value: "mute", label: "dp.duckMute" },
  { value: "pause", label: "dp.duckPause" },
] as const;

type Id = Parameters<Translator["t"]>[0];

function Switch({ label, sub, checked, onChange }: { label: Id; sub: Id; checked: boolean; onChange(on: boolean): void }) {
  const { t } = useT();
  return <SettingRow label={t(label)} description={t(sub)} control={<Toggle aria-label={t(label)} checked={checked} onChange={onChange} />} />;
}

/** A small heading over its rows. */
function Group({ title, children }: { title: Id; children: ReactNode }) {
  const { t } = useT();
  return (
    <div className="dp-group" role="group" aria-label={t(title)}>
      <h3 className="dp-group__title">{t(title)}</h3>
      {children}
    </div>
  );
}

/** Enter after the paste. With "Only copy" nothing is pasted, so the switch is off and locked; the saved value stays. */
function PressEnterRow({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const id = useId();
  const copy = s.settings.output === "copy";
  return (
    <SettingRow
      label={<span id={`${id}l`}>{t("dp.pressEnter")}</span>}
      description={<span id={`${id}d`}>{t(copy ? "dp.pressEnterCopy" : "dp.pressEnterSub")}</span>}
      control={
        <Toggle aria-labelledby={`${id}l`} aria-describedby={`${id}d`} disabled={copy} checked={!copy && s.settings.pressEnter} onChange={(pressEnter) => void patchDictation({ pressEnter })} />
      }
    />
  );
}

/** What happens with the text: pasted or only copied. */
function AfterRow({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const c = s.settings;
  return (
    <SettingRow
      className="lm-row--control"
      label={t("dp.after")}
      control={
        <Segmented
          label={t("dp.after")}
          value={c.output === "copy" ? "copy" : "paste"}
          onChange={(v) => {
            const paste = c.output === "keep" ? "keep" : "restore";
            void patchDictation({ output: v === "copy" ? "copy" : paste });
          }}
          items={[
            { id: "paste", label: t("dp.paste") },
            { id: "copy", label: t("dp.onlyCopy") },
          ]}
        />
      }
    />
  );
}

/** Who tidies, how well speech is heard, per-app styles, the clean-up rules and what happens with the text. */
function TextRows({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const [apps, setApps] = useState(false);
  const [rules, setRules] = useState(false);
  return (
    <Group title="dp.group.text">
      <SpeechRow className="lm-row--control" />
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
      <SettingRow
        className="lm-row--control"
        label={t("dp.rules")}
        description={t("dp.rulesSub")}
        control={
          <Button aria-haspopup="dialog" aria-label={`${t("dp.rulesChoose")}: ${t("dp.rules")}`} onClick={() => setRules(true)}>
            {t("dp.rulesChoose")}
          </Button>
        }
      />
      <AfterRow s={s} />
      {platformName() === "win32" && <PressEnterRow s={s} />}
      {apps && <AppStylesDialog s={s} onClose={() => setApps(false)} />}
      {rules && (
        <Modal open onClose={() => setRules(false)} title={t("dp.rules")} width={520} footer={<Button onClick={() => setRules(false)}>{t("vp.done")}</Button>}>
          <Cleanup s={s} />
        </Modal>
      )}
    </Group>
  );
}

function SoundRows({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const c = s.settings;
  return (
    <Group title="dp.group.sound">
      <Switch label="dp.sounds" sub="dp.soundsHint" checked={c.sounds.enabled} onChange={(enabled) => void patchDictation({ sounds: { ...c.sounds, enabled } })} />
      {c.sounds.enabled && (
        <SettingRow
          className="lm-row--control"
          label={t("dp.soundVolume")}
          description={t("dp.soundVolumeSub")}
          control={
            <Slider min={0} max={100} step={5} defaultValue={c.sounds.volume} aria-label={t("dp.soundVolume")} onCommit={(volume) => void patchDictation({ sounds: { ...c.sounds, volume } })} />
          }
        />
      )}
      <SettingRow
        className="lm-row--control"
        label={t("dp.lower")}
        description={t("dp.lowerSub")}
        control={
          <Select
            label={t("dp.lower")}
            value={c.duckAudio}
            onChange={(duckAudio) => void patchDictation({ duckAudio: duckAudio as typeof c.duckAudio })}
            options={DUCK.map((o) => ({ value: o.value, label: t(o.label) }))}
          />
        }
      />
    </Group>
  );
}

function MicRows({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const c = s.settings;
  const { confirm, dialog } = useAdvancedConfirm();
  return (
    <Group title="dp.mic">
      <Switch label="dp.holdKey" sub="dp.holdOnlySub" checked={c.mode === "hold-only"} onChange={(on) => void patchDictation({ mode: on ? "hold-only" : "tap-or-hold" })} />
      <SecondLanguageRow s={s} confirm={confirm} />
      {dialog}
      <Switch label="dp.micOpen" sub="dp.micOpenSub" checked={c.keepReady} onChange={(keepReady) => void patchDictation({ keepReady })} />
      {c.enabled && <SettingRow className="lm-row--control" label={t("dp.level")} control={<Meter bars={10} />} />}
    </Group>
  );
}

interface AdvancedProps {
  s: DictationStatus;
  dev: boolean;
  setDev(on: boolean): void;
  openHistory(): void;
}

function AdvancedRows({ s, dev, setDev, openHistory }: AdvancedProps) {
  const { t } = useT();
  const c = s.settings;
  return (
    <Group title="dp.group.advanced">
      {platformName() === "win32" && (
        <SettingRow
          className="lm-row--control"
          label={t("dp.mouse")}
          description={t("dp.mouseSub")}
          control={<HotkeyRecorder mouseOnly mouse slot="dictation" label={t("dp.shortcut")} value={c.hotkey} status={s} save={(hotkey) => patchDictation({ hotkey })} />}
        />
      )}
      <Switch label="dp.keepRec" sub="dp.keepRecSub" checked={c.keepRecordings} onChange={(keepRecordings) => void patchDictation({ keepRecordings })} />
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
    </Group>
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
            <TextRows s={s} />
            <SoundRows s={s} />
            <MicRows s={s} />
            <AdvancedRows s={s} dev={dev} setDev={setDev} openHistory={openHistory} />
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
          <SpeechModelsSection />
        </div>
      )}
    </>
  );
}
