import { useEffect, useState } from "react";
import { Banner, Button, Icon, Segmented, Select, SettingsSection, Toggle, SettingRow, Slider } from "@speakkit/ui";
import type { DictationStatus, HistoryItem } from "../../../shared/dictation/contract";
import { hotkeyLabels } from "../../../shared/dictation/keys";
import "../../../shared/i18n/packs/dictpages";
import { onDictationTab, takeDictationTab } from "../../dictation-tab";
import { useT, type Translator } from "../../i18n";
import { Page } from "../../ui";
import { WritingStyles } from "../app-styles";
import { SpeechModelsSection } from "../engines";
import { StatCards, type Stat } from "../stats";
import { Cleanup, cleanupRows } from "../vocabulary";
import { dictation, patchDictation, platformName } from "./api";
import { AUTO, FeedbackCard, Meter, micOptions, MicrophoneCard, OutputCard } from "./AudioCards";
import { failureTime, listenerStatus } from "./listener-model";
import { LANGUAGE_OPTIONS, languageNote } from "./model";
import { OtherAudioCard } from "./OtherAudioCard";
import { PermissionGuide } from "./PermissionGuide";
import { hotkeyFailedCopy } from "./permissions-model";
import { ShortcutsSections } from "./ShortcutsSection";
import { TileRow } from "./TileRow";
import { SecureInputNote } from "./MacNotices";
import { usePermissions } from "./usePermissions";
import { useDictation } from "./useDictation";
import "./dictation.css";
import "./dictation-page.css";

type T = Translator["t"];
const WORDS = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
const TYPING_WPM = 40;
/** The words under the status card and the shortcut row follow how the shortcut works. */
const MODE_LEAD = { hold: "dp.onLead", "hold-only": "dp.onLead", toggle: "dp.leadToggle", "double-tap": "dp.leadDouble", "tap-or-hold": "dp.leadTapOrHold" } as const;
const MODE_HINT = { hold: "dp.hintHold", "hold-only": "dp.hintHoldOnly", toggle: "dp.hintToggle", "double-tap": "dp.hintDouble", "tap-or-hold": "dp.shortcutHint" } as const;

/** Today's numbers from the history the page already has: words, speaking speed and the time typing would have taken. */
export function todayStats(items: readonly HistoryItem[], now: number) {
  const start = new Date(now).setHours(0, 0, 0, 0);
  const today = items.filter((i) => i.at >= start && i.kind !== "interrupted");
  const words = today.reduce((n, i) => n + WORDS(i.text), 0);
  const spoken = today.reduce((n, i) => n + i.durationMs, 0) / 60_000;
  const wpm = spoken > 0 ? Math.round(words / spoken) : 0;
  const savedMin = Math.max(0, Math.round(words / TYPING_WPM - spoken));
  const yesterday = items.filter((i) => i.at >= start - 86_400_000 && i.at < start && i.kind !== "interrupted").reduce((n, i) => n + WORDS(i.text), 0);
  const vsYesterday = yesterday > 0 ? Math.round(((words - yesterday) / yesterday) * 100) : null;
  return { vsYesterday, count: today.length, words, wpm, savedMin, times: wpm ? Math.round((wpm / TYPING_WPM) * 10) / 10 : 0, hours: Math.round(savedMin / 6) / 10 };
}

function useHistoryItems(s: DictationStatus) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  useEffect(() => {
    let live = true;
    dictation.historyList(undefined).then(
      (l) => live && setItems(l),
      (e: unknown) => console.error("could not read the history for today's figures", e), // the figures stay as they were; the History page shows its own error
    );
    return () => void (live = false);
  }, [s.historyCount, s.historyRev]);
  return items;
}

function Stats({ s, t }: { s: DictationStatus; t: T }) {
  const n = todayStats(useHistoryItems(s), Date.now());
  const none = t("dp.noStats");
  const stats: Stat[] = [
    { label: t("dp.wordsToday"), value: n.words.toLocaleString(), note: n.vsYesterday !== null ? t("dp.vsYesterday", { n: `${n.vsYesterday >= 0 ? "+" : ""}${n.vsYesterday}` }) : n.count ? t("dp.dictationsToday", { n: n.count }) : none, icon: "keyboard", tone: "blue", good: n.vsYesterday === null ? n.count > 0 : n.vsYesterday >= 0 },
    { label: t("dp.speed"), value: String(n.wpm), unit: t("dp.wpm"), note: n.wpm ? t("dp.vsTyping", { n: n.times }) : none, icon: "microphone", tone: "green" },
    { label: t("dp.saved"), value: String(n.savedMin), unit: t("dp.min"), note: n.savedMin ? t("dp.todaySaved", { t: `${n.hours} h` }) : none, icon: "history", tone: "purple" },
  ];
  return <StatCards stats={stats} />;
}

function StatusCard({ s, t }: { s: DictationStatus; t: T }) {
  const key = hotkeyLabels(s.settings.hotkey, platformName()).join(" + ");
  return (
    <div className="dp-status" data-on={s.settings.enabled || undefined} data-testid="dictation-status">
      <span className="dp-status__icon">
        <Icon name="microphone" size={24} />
      </span>
      <div className="dp-status__text">
        <h2>{s.settings.enabled ? t("dp.on") : t("dp.off")}</h2>
        <p>{s.settings.enabled ? t(MODE_LEAD[s.settings.mode]) : t("dp.offLead", { key })}</p>
      </div>
      {key && <kbd className="dp-chip">{key}</kbd>}
      <Toggle aria-label={t("dp.toggle")} checked={s.settings.enabled} disabled={!s.supported} onChange={(on) => void dictation.setEnabled(on)} />
    </div>
  );
}

/** Only when the shortcut cannot work: said right under the status card, where it is seen first. */
function Problems({ s, t }: { s: DictationStatus; t: T }) {
  const permissions = usePermissions();
  const l = listenerStatus(s);
  const failed = hotkeyFailedCopy(platformName(), permissions?.guides.dictation.next ?? null, t);
  const f = s.lastFailure;
  return (
    <>
      {!s.supported && (
        <Banner tone="info" title={t("dp.unsupported")}>
          {null}
        </Banner>
      )}
      {s.hotkeyFailed && (
        <Banner tone="error" title={failed.title}>
          {failed.text}
        </Banner>
      )}
      {!s.hotkeyFailed && l.tone === "problem" && s.mic.kind !== "none" && (
        <Banner tone="error" title={l.label}>
          {l.detail}
        </Banner>
      )}
      <SecureInputNote />
      <PermissionGuide status={permissions} onAct={(id, action) => void (action === "request" ? window.speakkitPermissions?.request(id) : window.speakkitPermissions?.openSettings(id))} />
      {f && (
        <Banner
          tone="error"
          title={`${t("dp.problem")}: ${f.text}`}
          action={
            <span className="dict-status__acts">
              {f.retry && <Button onClick={() => dictation.hudAction("retry")}>{t("dp.tryAgain")}</Button>}
              <Button onClick={() => dictation.hudAction("dismiss")}>{t("dp.dismiss")}</Button>
            </span>
          }
        >
          {failureTime(f.at, Date.now())}
        </Banner>
      )}
    </>
  );
}

const sizeText = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);
type Model = DictationStatus["models"][number];

function ModelCard({ m, label, blurb, tag, t }: { m: Model; label: string; blurb: string; tag?: string; t: T }) {
  const pct = m.progress && m.progress.kind !== "preparing" ? Math.round(m.progress.fraction * 100) : null;
  return (
    <div className="dp-model" data-chosen={m.selected || undefined} data-testid={`model-${m.tag.toLowerCase()}`}>
      <div className="dp-model__top">
        <span>{label}</span>
        <span className="dp-model__tag">{m.selected ? t("dp.inUse") : (tag ?? "")}</span>
      </div>
      <p>{blurb}</p>
      <div className="dp-model__foot">
        <p>{pct !== null ? t("dp.downloading", { pct }) : m.installed ? t("dp.installed", { size: sizeText(m.bytes) }) : t("dp.downloadOnce", { size: sizeText(m.bytes) })}</p>
        {!m.installed && !m.progress && (
          <Button iconLeft="download" onClick={() => void dictation.downloadModel(m.id)}>
            {t("dp.getIt")}
          </Button>
        )}
        {m.installed && !m.selected && <Button onClick={() => void patchDictation({ model: m.id })}>{t("dp.useIt")}</Button>}
      </div>
    </div>
  );
}

/** Fast / Accurate: two cards. The chosen model keeps working while the other downloads. */
function QualityChooser({ s, t }: { s: DictationStatus; t: T }) {
  const none = !s.models.some((m) => m.installed);
  const [choice, setOpen] = useState<boolean>();
  const pick = (tag: string) => s.models.find((m) => m.tag === tag && !m.more) ?? s.models.find((m) => m.tag === tag);
  const fast = pick("Fast");
  const accurate = pick("Accurate");
  const chosen = s.models.find((m) => m.selected);
  // Closed until asked for; open by itself while there is no model yet or one is downloading.
  const open = choice ?? (none || s.models.some((m) => m.progress));
  const lead = fast && accurate ? t("dp.qualityLead", { fast: sizeText(fast.bytes), accurate: sizeText(accurate.bytes) }) : "";
  return (
    <div className="dp-quality" data-testid="speech-quality">
      <div className="dp-quality__head">
        <span className="dp-tile dp-tile--purple" aria-hidden="true">
          <Icon name="sparkles" size={18} />
        </span>
        <div className="dp-quality__text">
          <h4>{none ? t("dp.noModel") : t("dp.quality")}</h4>
          <p>{none ? t("dp.noModelHint") : lead}</p>
        </div>
        <Button iconRight={open ? "chevron-up" : "chevron-down"} aria-expanded={open} onClick={() => setOpen(!open)}>
          {chosen?.tag === "Accurate" ? t("dp.accurate") : t("dp.fast")}
        </Button>
      </div>
      {open && (
        <div className="dp-quality__cards">
            {fast && <ModelCard m={fast} label={t("dp.fast")} blurb={t("dp.fastBlurb")} t={t} />}
            {accurate && <ModelCard m={accurate} label={t("dp.accurate")} blurb={t("dp.accurateBlurb")} tag={t("dp.larger")} t={t} />}
        </div>
      )}
    </div>
  );
}

function Main({ s, t, showShortcuts }: { s: DictationStatus; t: T; showShortcuts: () => void }) {
  const c = s.settings;
  const model = s.models.find((m) => m.selected);
  const languages = LANGUAGE_OPTIONS.filter((l) => l.value === "auto" || l.value === "keyboard" || !model || model.languages.includes(l.value));
  const rows = cleanupRows(c.language).filter((r) => !r.unavailable);
  const tidy = rows.some((r) => c.cleanup[r.key]);
  useEffect(() => {
    void dictation.micDevices();
  }, [s.enabled]);
  return (
    <SettingsSection title="">
      <TileRow
        icon="keyboard"
        tone="blue"
        label={t("dp.shortcut")}
        description={t(MODE_HINT[c.mode])}
        control={
          <span className="dict-status__acts">
            <kbd className="dp-chip">{hotkeyLabels(c.hotkey, platformName()).join(" + ")}</kbd>
            <Button variant="ghost" onClick={showShortcuts}>
              {t("dp.allShortcuts")}
            </Button>
          </span>
        }
      />
      <TileRow
        icon="microphone"
        tone="green"
        className="lm-row--control"
        label={t("dp.mic")}
        description={t("dp.micAuto")}
        control={
          <span className="dict-status__acts">
            {c.enabled && <Meter bars={10} />}
            <Select label={t("dp.mic")} value={c.microphone || AUTO} onChange={(m) => void patchDictation({ microphone: m === AUTO ? "" : m })} options={micOptions(s.devices, c.microphone)} />
          </span>
        }
      />
      <TileRow
        icon="world"
        tone="blue"
        className="lm-row--control"
        label={t("dp.language")}
        description={t(languageNote(c.language))}
        control={<Select label={t("dp.language")} value={c.language} onChange={(language) => void patchDictation({ language: language as typeof c.language })} options={languages} />}
      />
      <TileRow
        icon="copy"
        tone="blue"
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
      <QualityChooser s={s} t={t} />
      <TileRow
        icon="sparkles"
        tone="blue"
        label={t("dp.tidy")}
        description={t("dp.tidyHint")}
        control={<Toggle aria-label={t("dp.tidy")} checked={tidy} onChange={(on) => void patchDictation({ cleanup: { ...c.cleanup, ...Object.fromEntries(rows.map((r) => [r.key, on])) } })} />}
      />
      <TileRow
        icon="microphone"
        tone="amber"
        label={t("dp.sounds")}
        description={t("dp.soundsHint")}
        control={<Toggle aria-label={t("dp.sounds")} checked={c.sounds.enabled} onChange={(enabled) => void patchDictation({ sounds: { ...c.sounds, enabled } })} />}
      />
    </SettingsSection>
  );
}

const DUCK = [
  { value: "nothing", label: "Do nothing" },
  { value: "lower", label: "Lower the volume" },
  { value: "mute", label: "Mute" },
  { value: "pause", label: "Pause playback" },
];

/** The first two More options rows: tick volume and what happens to music. */
function MoreRows({ s, t }: { s: DictationStatus; t: T }) {
  const c = s.settings;
  return (
    <div>
      {c.sounds.enabled && (
        <SettingRow
          className="lm-row--control"
          label={t("dp.soundVolume")}
          description={t("dp.soundVolumeSub")}
          control={<Slider min={0} max={100} step={5} defaultValue={c.sounds.volume} aria-label={t("dp.soundVolume")} onCommit={(volume) => void patchDictation({ sounds: { ...c.sounds, volume } })} />}
        />
      )}
      <SettingRow
        className="lm-row--control"
        label={t("dp.music")}
        control={<Select label={t("dp.music")} value={c.duckAudio} onChange={(duckAudio) => void patchDictation({ duckAudio: duckAudio as typeof c.duckAudio })} options={DUCK} />}
      />
    </div>
  );
}

/** Hold only, No full stop and the open microphone. */
function ModeRows({ s, t }: { s: DictationStatus; t: T }) {
  const c = s.settings;
  return (
    <div>
      <SettingRow label={t("dp.holdOnly")} description={t("dp.holdOnlySub")} control={<Toggle aria-label={t("dp.holdOnly")} checked={c.mode === "hold-only"} onChange={(on) => void patchDictation({ mode: on ? "hold-only" : "tap-or-hold" })} />} />
      <SettingRow
        label={t("dp.noStop")}
        description={t("dp.noStopSub")}
        control={<Toggle aria-label={t("dp.noStop")} checked={c.cleanup.stripFinalStop} onChange={(stripFinalStop) => void patchDictation({ cleanup: { ...c.cleanup, stripFinalStop } })} />}
      />
      <SettingRow label={t("dp.micOpen")} description={t("dp.micOpenSub")} control={<Toggle aria-label={t("dp.micOpen")} checked={c.keepReady} onChange={(keepReady) => void patchDictation({ keepReady })} />} />
    </div>
  );
}

/** Dictation: status, today's numbers, a try-it field, the few settings people change, and the rest under More options. */
export function DictationPage({ openHistory }: { openHistory: () => void }) {
  const s = useDictation();
  const { t } = useT();
  const [more, setMore] = useState(() => takeDictationTab() === "models");
  const [dev, setDev] = useState(more); // a jump to the speech models lands inside Developer
  useEffect(
    () =>
      onDictationTab((tab) => {
        if (tab !== "models") return;
        setMore(true);
        setDev(true);
      }),
    [],
  );
  if (!s)
    return (
      <Page title={t("dp.title")} lead={t("dp.lead")}>
        {null}
      </Page>
    );
  const key = hotkeyLabels(s.settings.hotkey, platformName()).join(" + ");
  return (
    <Page title={t("dp.title")} lead={t("dp.lead")}>
      <StatusCard s={s} t={t} />
      <Problems s={s} t={t} />
      {s.settings.enabled && <Stats s={s} t={t} />}
      {s.settings.enabled && (
        <div className="lm-card dp-try">
          <label htmlFor="dict-test">{t("dp.tryIt")}</label>
          <div className="dp-try__field">
            <Icon name="microphone" size={16} />
            <textarea id="dict-test" rows={1} placeholder={t("dp.tryPlaceholder", { key })} />
          </div>
        </div>
      )}
      <Main s={s} t={t} showShortcuts={() => {
          setMore(true);
          setDev(true);
        }} />
      <WritingStyles s={s} />
      <div className="lm-card dp-more">
        <button type="button" className="dp-more__toggle" aria-expanded={more} onClick={() => setMore(!more)}>
          <span>{t("dp.more")}</span>
          <span>
            {more ? t("dp.hide") : t("dp.moreHint")} <Icon name={more ? "chevron-up" : "chevron-down"} size={16} />
          </span>
        </button>
        {more && (
          <>
            <MoreRows s={s} t={t} />
            <div className="dp-more__history">
              <span className="dp-tile dp-tile--blue" aria-hidden="true">
                <Icon name="history" size={16} />
              </span>
              <span className="dp-more__text">
                {t("dp.historyRow")}
                <small>{t("dp.historyKept", { n: s.historyCount })}</small>
              </span>
              <Button variant="ghost" iconRight="arrow-right" onClick={openHistory}>
                {t("dp.viewHistory")}
              </Button>
            </div>
            <ModeRows s={s} t={t} />
            <div className="dp-more__history">
              <span className="dp-tile dp-tile--grey" aria-hidden="true">
                <Icon name="settings" size={16} />
              </span>
              <span className="dp-more__text">
                {t("dp.developer")}
                <small>{t("dp.developerSub")}</small>
              </span>
              <Button aria-expanded={dev} iconRight="arrow-right" onClick={() => setDev(!dev)}>
                {t(dev ? "dp.hide" : "dp.open")}
              </Button>
            </div>
            {dev && (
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
        )}
      </div>
    </Page>
  );
}
