import { useEffect, useReducer } from "react";
import { Button, Icon, IconButton, Select, TextInput } from "@speakkit/ui";
import { VOICE_CHAT_PROVIDER_INFO, VOICE_CHAT_VOICES, type VoiceChatCompany, type VoiceChatProvider, type VoiceChatVoice } from "@speakkit/protocol";
import type { AppState } from "../../../shared/ipc";
import { normalizeApiKey } from "../../../shared/voice-chat";
import { api } from "../../ui";
import { changeSystem } from "../../change";
import { ModelCard } from "./ModelCard";
import { cardReducer, COMPANY_NAMES, initCard, type CardAction, type CardState } from "./voice-chat-model";
import "../../../shared/i18n/packs/voices";
import { useT } from "../../i18n";
import "./voice-chat.css";

const VOICE_OPTIONS = VOICE_CHAT_VOICES.map((v) => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1) }));
type Dispatch = (a: CardAction) => void;

/** Runs a call to main and dispatches its result; a call that throws shows a general message. */
async function attempt(dispatch: Dispatch, run: () => Promise<CardAction>): Promise<void> {
  try {
    dispatch(await run());
  } catch {
    dispatch({ type: "failed" });
  }
}

function useKeyActions(st: CardState, dispatch: Dispatch) {
  const { company } = st;
  return {
    save: async () => {
      if (st.busy) return;
      const key = normalizeApiKey(st.draft, company);
      if (!key) return dispatch({ type: "invalid" });
      dispatch({ type: "busy", what: "save" });
      await attempt(dispatch, async () => ({ type: "saved", result: await api.voiceChatSetKey(key, company) }));
    },
    test: async () => {
      if (st.busy) return;
      dispatch({ type: "busy", what: "test" });
      await attempt(dispatch, async () => ({ type: "tested", result: await api.voiceChatTestKey(company) }));
    },
    remove: async () => {
      if (st.busy) return;
      dispatch({ type: "busy", what: "remove" });
      await attempt(dispatch, async () => ({ type: "removed", status: await api.voiceChatRemoveKey(company) }));
    },
  };
}

/** The key of one company: its state and its actions. The status is asked for once. */
function useKeyCard(company: VoiceChatCompany) {
  const [st, dispatch] = useReducer(cardReducer, company, initCard);
  useEffect(() => {
    api.voiceChatStatus(company).then(
      (status) => dispatch({ type: "loaded", status }),
      () => dispatch({ type: "failed" }),
    );
  }, [company]);
  return { st, dispatch };
}

/** The key field. Its text is the only place the renderer holds a key, and Save empties it. */
function KeyField({ st, dispatch, save }: { st: CardState; dispatch: Dispatch; save: () => Promise<void> }) {
  const { t } = useT();
  return (
    <div className="sk-vckey__field">
      <TextInput
        id="voice-chat-key"
        className="sk-vckey__input"
        type={st.reveal ? "text" : "password"}
        value={st.draft}
        placeholder={st.status?.hasKey ? t("vc.keySaved") : t("vc.paste", { company: COMPANY_NAMES[st.company] })}
        frameClassName={st.badKey ? "is-error" : ""}
        aria-invalid={st.badKey || undefined}
        aria-describedby="voice-chat-notice"
        disabled={st.status?.canEncrypt === false || st.busy !== null}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => dispatch({ type: "draft", text: e.target.value })}
        onKeyDown={(e) => e.key === "Enter" && st.draft && st.busy === null && void save()}
      />
      {st.draft ? <IconButton name={st.reveal ? "eye-off" : "eye"} label={t(st.reveal ? "vc.hide" : "vc.show")} aria-pressed={st.reveal} onClick={() => dispatch({ type: "reveal" })} /> : null}
    </div>
  );
}

const NOTICE_ICON = { ok: "circle-check", error: "alert-circle", info: "info-circle" } as const;

/** Save while there is a new key or none, else Test and Remove. */
function KeyButtons({ st, canEncrypt, save, test, remove }: { st: CardState; canEncrypt: boolean } & ReturnType<typeof useKeyActions>) {
  const { t } = useT();
  const idle = st.busy === null;
  if (st.draft || !st.status?.hasKey)
    return (
      // Google's key is tested before it is saved, so its save says that it checks.
      <Button variant="primary" loading={st.busy === "save"} disabled={!canEncrypt || !idle || !st.draft.trim()} onClick={() => void save()}>
        {t(st.busy === "save" && st.company === "google" ? "vc.saving" : "vc.save")}
      </Button>
    );
  return (
    <>
      <Button loading={st.busy === "test"} disabled={!idle} onClick={() => void test()}>
        {t("vc.test")}
      </Button>
      <Button loading={st.busy === "remove"} disabled={!idle} onClick={() => void remove()}>
        {t("vc.remove")}
      </Button>
    </>
  );
}

/** The key card of a company: key field, buttons and what happened; the tests render it with a given state. */
export function VoiceChatKeyRows({ st, dispatch }: { st: CardState; dispatch: Dispatch }) {
  const { t } = useT();
  const actions = useKeyActions(st, dispatch);
  const canEncrypt = st.status?.canEncrypt !== false;
  return (
    <div className="sk-vc__tray">
      <section className="sk-vc__card sk-vc__account">
        <div className="sk-vc__head">
          <div className="sk-vc__text">
            <h3>
              <label htmlFor="voice-chat-key">{t("vc.key", { company: COMPANY_NAMES[st.company] })}</label>
            </h3>
            <p>{t(canEncrypt ? `vc.help.${st.company}` : "vc.noEncryption")}</p>
          </div>
          <button type="button" className="sk-vc__link" onClick={() => void api.openExternal(`${st.company}-key`)}>
            {t(`vc.getKey.${st.company}`)}
            <Icon name="external-link" size={16} />
          </button>
        </div>
        <div className="sk-vc__row">
          <KeyField st={st} dispatch={dispatch} save={actions.save} />
          <KeyButtons st={st} canEncrypt={canEncrypt} {...actions} />
        </div>
        {/* The live region is always there, so a screen reader announces the text when it appears. */}
        <span id="voice-chat-notice" role="status" className="sk-vckey__notice" data-tone={st.notice?.tone} data-testid="voice-chat-notice">
          {st.notice ? (
            <>
              <Icon name={NOTICE_ICON[st.notice.tone]} size={16} />
              {st.notice.text}
            </>
          ) : null}
        </span>
        {st.company === "google" ? (
          <p className="sk-vckey__notice">
            <Icon name="info-circle" size={16} />
            {t("vc.freePlan")}
          </p>
        ) : null}
      </section>
    </div>
  );
}

/** The Voice chat tab: the model, the key of its company (kept encrypted by main, never shown again) and the voice. */
export function VoiceChatCard({ s }: { s: AppState }) {
  const { t } = useT();
  const keys = { openai: useKeyCard("openai"), google: useKeyCard("google") };
  const provider = s.config.voiceChatProvider;
  const { company } = VOICE_CHAT_PROVIDER_INFO[provider];
  const pick = (p: VoiceChatProvider) => void changeSystem({ voiceChatProvider: p });
  return (
    <>
      <ModelCard value={provider} hasKey={{ openai: keys.openai.st.status?.hasKey, google: keys.google.st.status?.hasKey }} onPick={pick} />
      <VoiceChatKeyRows key={company} {...keys[company]} />
      <div className="sk-vc__tray">
        <section className="sk-vc__card">
          <div className="sk-vc__setting">
            <div className="sk-vc__text">
              <h3>{t("vc.voice")}</h3>
              <p>{t(company === "openai" ? "vc.voiceHint" : "vc.voiceGoogle")}</p>
            </div>
            {company === "openai" ? (
              <Select
                className="sk-vc__voice"
                label={t("vc.voiceAria")}
                value={s.config.voiceChatVoice}
                onChange={(v) => void changeSystem({ voiceChatVoice: v as VoiceChatVoice })}
                options={VOICE_OPTIONS}
              />
            ) : null}
          </div>
        </section>
      </div>
    </>
  );
}
