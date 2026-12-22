import { lazy, Suspense, useEffect, useMemo, useReducer, useState, type Dispatch, type ReactNode } from "react";
import { Badge, Banner, Button, EmptyState, Icon, Select, StatusPill, Tabs, TextInput } from "@speakkit/ui";
import type { Voice } from "@speakkit/protocol";
import type { AppState } from "../../../shared/ipc";
import { usePlayer } from "../../pages";
import { onVoicesTab } from "../../voices-tab";
import { api, cleanError, Page } from "../../ui";
import { filterVoices, initVoices, langLabel, previewText, voicesReducer } from "./model";
import { GRADE_TONE } from "./grade";
import { useT } from "../../i18n";
import "../../../shared/i18n/packs/voices";
import "./voices.css";

type VoicesTab = "voices" | "pron" | "chat";
type VoicesDispatch = Dispatch<Parameters<typeof voicesReducer>[1]>;

interface CardProps {
  voice: Voice;
  isDefault: boolean;
  playing: boolean;
  onPreview(): void;
}

function VoiceCard({ voice: v, isDefault, playing: on, onPreview }: CardProps) {
  const { t } = useT();
  return (
    <div className="sk-voice" data-voice={v.id} role="group" aria-label={v.name}>
      <div className="sk-voice__h">
        <span className="sk-voice__icon" data-default={isDefault || undefined}>
          <Icon name="microphone" size={18} />
        </span>
        <div style={{ flex: 1 }}>
          <b>
            {v.name}
            {isDefault && <Badge>{t("v.default")}</Badge>}
          </b>
          <small>{langLabel(v)}</small>
        </div>
      </div>
      <div className="sk-voice__f">
        <StatusPill tone={GRADE_TONE[v.quality]}>{t("v.gradeLabel", { grade: v.quality })}</StatusPill>
        <Button
          size="sm"
          variant={on ? "primary" : "secondary"}
          iconLeft={on ? "player-stop" : "player-play"}
          aria-label={t(on ? "v.stopAria" : "v.previewAria", { name: v.name })}
          onClick={onPreview}
        >
          {t(on ? "v.stop" : "v.preview")}
        </Button>
      </div>
    </div>
  );
}

/** Loads the voice list once the engine is usable, and again when the pairing token changes. */
function useVoiceList(s: AppState, dispatch: VoicesDispatch) {
  const state = s.health?.engine.state;
  const usable = state === "ready" || state === "unloaded";
  useEffect(() => {
    api
      .voices()
      .then((v) => dispatch({ type: "loaded", voices: v.voices }))
      .catch((e) => dispatch({ type: "failed", message: cleanError(e) }));
  }, [usable, s.token, dispatch]);
}

function Toolbar({ st, shown, dispatch }: { st: ReturnType<typeof initVoices>; shown: number; dispatch: VoicesDispatch }) {
  const { t } = useT();
  const grades = [...new Set(st.voices.map((v) => v.quality))].sort();
  const accents = [
    { value: "all", label: t("v.allAccents") },
    { value: "en-US", label: t("v.f.en-US") },
    { value: "en-GB", label: t("v.f.en-GB") },
  ];
  const qualities = [{ value: "all", label: t("v.anyQuality") }, ...grades.map((g) => ({ value: g, label: t("v.gradeLabel", { grade: g }) }))];
  return (
    <div className="sk-voice-tools">
      <TextInput
        className="sk-voice-search"
        icon="search"
        aria-label={t("v.search")}
        placeholder={t("v.search")}
        value={st.query}
        onChange={(e) => dispatch({ type: "query", query: e.target.value })}
      />
      <Select label={t("v.accent")} value={st.accent || "all"} options={accents} onChange={(v) => dispatch({ type: "accent", accent: v === "all" ? "" : (v as Voice["lang"]) })} />
      <Select label={t("v.quality")} value={st.quality || "all"} options={qualities} onChange={(v) => dispatch({ type: "quality", quality: v === "all" ? "" : (v as Voice["quality"]) })} />
      <span className="sk-voice-count">{t("v.count", { n: shown })}</span>
    </div>
  );
}

/** The voice list with its filters; `onFix` goes to the Pronunciations tab. */
function VoiceList({ s, onFix }: { s: AppState; onFix(): void }) {
  const { t } = useT();
  const [st, dispatch] = useReducer(voicesReducer, undefined, initVoices);
  const { playing, error, toggle } = usePlayer();
  useVoiceList(s, dispatch);
  const shown = useMemo(() => filterVoices(st.voices, st.query, st.accent, st.quality), [st.voices, st.query, st.accent, st.quality]);
  const failure = error || st.error;
  return (
    <>
      {failure && <Banner tone="error">{failure}</Banner>}
      <Toolbar st={st} shown={shown.length} dispatch={dispatch} />
      <Banner tone="info" icon="adjustments-horizontal" title={t("v.fixTitle")} action={<Button onClick={onFix}>{t("v.fixAction")}</Button>} role="status">
        {t("v.fixBody")}
      </Banner>
      {st.voices.length === 0 && !st.error ? (
        <EmptyState icon="microphone" title={t("v.empty")}>
          {t("v.emptyBody")}
        </EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState icon="search" title={t("v.noMatch")} />
      ) : (
        <div className="sk-voices" data-testid="voices">
          {shown.map((v) => (
            <VoiceCard key={v.id} voice={v} isDefault={v.id === s.config.voice} playing={playing === v.id} onPreview={() => void toggle(v.id, previewText(v.name))} />
          ))}
        </div>
      )}
    </>
  );
}

/** The pronunciations load with the Vocabulary code, which the shell keeps out of its first paint. */
const Pronunciations = lazy(() => import("../vocabulary").then((m) => ({ default: m.Pronunciations })));

/** Whether there is no saved OpenAI key; false until main has answered. */
function useKeyMissing(tab: VoicesTab): boolean {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (tab === "chat") return;
    api.voiceChatStatus().then(
      (status) => setMissing(!status.hasKey),
      () => setMissing(false),
    );
  }, [tab]);
  return missing;
}

const LEADS = { voices: "v.lead", pron: "v.pronLead", chat: "vc.lead" } as const;

/** `chat` is the Voice chat tab's content, handed in by the voice-chat feature. */
export function VoicesPage({ s, chat, initial = "voices" }: { s: AppState; chat?: ReactNode; initial?: VoicesTab }) {
  const { t } = useT();
  const [tab, setTab] = useState<VoicesTab>(initial);
  useEffect(() => onVoicesTab(setTab), []);
  const keyMissing = useKeyMissing(tab);
  const tabs = [
    { id: "voices", label: t("v.title") },
    { id: "pron", label: t("v.tab.pron") },
    { id: "chat", label: t("vc.title") },
  ];
  return (
    <Page title={t("v.title")} lead={t(LEADS[tab])} wide>
      <div className="sk-voice-tabs">
        <Tabs label={t("v.tabs")} items={tabs} value={tab} onChange={(id) => setTab(id as VoicesTab)} />
        {keyMissing && tab !== "chat" && <StatusPill icon="lock">{t("v.needsKey")}</StatusPill>}
      </div>
      {tab === "voices" && <VoiceList s={s} onFix={() => setTab("pron")} />}
      {tab === "pron" && (
        <Suspense fallback={null}>
          <Pronunciations voice={s.config.voice} />
        </Suspense>
      )}
      {tab === "chat" && chat}
    </Page>
  );
}
