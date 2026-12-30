import { lazy, Suspense, useEffect, useReducer, useState, type ReactNode } from "react";
import { Segmented, TextInput } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { onVoicesTab } from "../../voices-tab";
import { api, cleanError, Page } from "../../ui";
import { initVoices, voicesReducer } from "./model";
import { VoiceList } from "./VoiceList";
import { useT } from "../../i18n";
import "../../../shared/i18n/packs/voices";
import "./voices.css";

type VoicesTab = "voices" | "pron" | "chat";

/** The pronunciations load with the Vocabulary code, which the shell keeps out of its first paint. */
const Pronunciations = lazy(() => import("../vocabulary").then((m) => ({ default: m.Pronunciations })));

/** Loads the voice list once the engine is usable, and again when the pairing token changes. */
function useVoiceList(s: AppState) {
  const [st, dispatch] = useReducer(voicesReducer, undefined, initVoices);
  const state = s.health?.engine.state;
  const usable = state === "ready" || state === "unloaded";
  useEffect(() => {
    api
      .voices()
      .then((v) => dispatch({ type: "loaded", voices: v.voices }))
      .catch((e) => dispatch({ type: "failed", message: cleanError(e) }));
  }, [usable, s.token]);
  return [st, dispatch] as const;
}

/** `chat` is the Voice chat tab's content, handed in by the voice-chat feature. */
export function VoicesPage({ s, chat, initial = "voices" }: { s: AppState; chat?: ReactNode; initial?: VoicesTab }) {
  const { t } = useT();
  const [tab, setTab] = useState<VoicesTab>(initial);
  useEffect(() => onVoicesTab(setTab), []);
  const [st, dispatch] = useVoiceList(s);
  const loading = !st.loaded && !st.error;
  const voicesLead = loading ? "v.loading" : "v.lead";
  const otherLead = tab === "pron" ? "v.pronLead" : voicesLead;
  const lead = tab === "chat" ? "vc.lead" : otherLead;
  const tabs = [
    { id: "voices", label: t("v.title") },
    { id: "pron", label: t("v.tab.pron") },
    { id: "chat", label: t("vc.title") },
  ];
  return (
    <Page title={t("v.title")} lead={t(lead)} wide>
      <div className="vo-bar">
        <Segmented label={t("v.tabs")} items={tabs} value={tab} onChange={(id) => setTab(id as VoicesTab)} />
        {tab === "voices" && (
          <TextInput
            className="vo-search"
            icon="search"
            aria-label={t("v.search")}
            placeholder={t("v.search")}
            disabled={loading}
            value={st.query}
            onChange={(e) => dispatch({ type: "query", query: e.target.value })}
          />
        )}
      </div>
      {tab === "voices" && <VoiceList s={s} st={st} dispatch={dispatch} />}
      {tab === "pron" && (
        <Suspense fallback={null}>
          <Pronunciations voice={s.config.voice} />
        </Suspense>
      )}
      {tab === "chat" && chat}
    </Page>
  );
}
