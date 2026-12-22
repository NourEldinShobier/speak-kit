import { useEffect, useReducer } from "react";
import { Button, Icon, IconButton, Select, StatusPill, TextInput } from "@speakkit/ui";
import { VOICE_CHAT_MODEL, VOICE_CHAT_VOICES, type VoiceChatVoice } from "@speakkit/protocol";
import type { AppState } from "../../../shared/ipc";
import { normalizeApiKey } from "../../../shared/voice-chat";
import { api } from "../../ui";
import { changeSystem } from "../../change";
import { cardReducer, initCard, keyLine, keyHelp, noEncryption, type CardAction, type CardState } from "./voice-chat-model";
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
  return {
    save: async () => {
      if (st.busy) return;
      const key = normalizeApiKey(st.draft);
      if (!key) return dispatch({ type: "invalid" });
      dispatch({ type: "busy", what: "save" });
      await attempt(dispatch, async () => ({ type: "saved", result: await api.voiceChatSetKey(key) }));
    },
    test: async () => {
      if (st.busy) return;
      dispatch({ type: "busy", what: "test" });
      await attempt(dispatch, async () => ({ type: "tested", result: await api.voiceChatTestKey() }));
    },
    remove: async () => {
      if (st.busy) return;
      dispatch({ type: "busy", what: "remove" });
      await attempt(dispatch, async () => ({ type: "removed", status: await api.voiceChatRemoveKey() }));
    },
  };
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
        placeholder={st.status?.hasKey ? t("vc.saved") : "sk-..."}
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

/** The OpenAI account card: key state, key field and buttons; the tests render it with a given state. */
export function VoiceChatKeyRows({ st, dispatch }: { st: CardState; dispatch: Dispatch }) {
  const { t } = useT();
  const { save, test, remove } = useKeyActions(st, dispatch);
  const hasKey = !!st.status?.hasKey;
  const idle = st.busy === null;
  const canEncrypt = st.status?.canEncrypt !== false;
  return (
    <section className="lm-card lm-card--plain sk-vc">
      <div className="sk-vc__head">
        <span className="sk-vc__icon">
          <Icon name="key" size={20} />
        </span>
        <div className="sk-vc__text">
          <h3>{t("vc.account")}</h3>
          <p>
            {t("vc.accountLead")} {canEncrypt ? keyHelp() : noEncryption()}
          </p>
        </div>
        <StatusPill tone={hasKey ? "green" : "neutral"} {...(hasKey && { icon: "check" as const })}>
          {keyLine(st)}
        </StatusPill>
      </div>
      <label className="sk-vc__label" htmlFor="voice-chat-key">
        {t("vc.keyLabel")}
      </label>
      <div className="sk-vc__row">
        <KeyField st={st} dispatch={dispatch} save={save} />
        {st.draft ? (
          <Button variant="primary" loading={st.busy === "save"} disabled={!canEncrypt || !idle || !st.draft.trim()} onClick={() => void save()}>
            {t("vc.save")}
          </Button>
        ) : null}
        <Button loading={st.busy === "test"} disabled={!hasKey || !idle} onClick={() => void test()}>
          {t("vc.test")}
        </Button>
        <Button loading={st.busy === "remove"} disabled={!hasKey || !idle} onClick={() => void remove()}>
          {t("vc.remove")}
        </Button>
      </div>
      {/* The live region is always there, so a screen reader announces the text when it appears. */}
      <span role="status" className="sk-vckey__notice" data-tone={st.notice?.tone} data-testid="voice-chat-notice">
        {st.notice?.text}
      </span>
    </section>
  );
}

/** The Voice chat tab: the OpenAI key (kept encrypted by main, never shown again), the voice and the model. */
export function VoiceChatCard({ s }: { s: AppState }) {
  const { t } = useT();
  const [st, dispatch] = useReducer(cardReducer, undefined, initCard);
  useEffect(() => {
    api.voiceChatStatus().then(
      (status) => dispatch({ type: "loaded", status }),
      () => dispatch({ type: "failed" }),
    );
  }, []);
  return (
    <>
      <VoiceChatKeyRows st={st} dispatch={dispatch} />
      <section className="lm-card lm-card--plain sk-vc">
        <div className="sk-vc__head">
          <span className="sk-vc__icon sk-vc__icon--voice">
            <Icon name="microphone" size={20} />
          </span>
          <div className="sk-vc__text">
            <h3>{t("vc.voice")}</h3>
            <p>{t("vc.voiceHint")}</p>
          </div>
          <Select label={t("vc.voiceAria")} value={s.config.voiceChatVoice} onChange={(v) => void changeSystem({ voiceChatVoice: v as VoiceChatVoice })} options={VOICE_OPTIONS} />
        </div>
        <dl className="sk-vc__model">
          <dt>{t("vc.model")}</dt>
          <dd>{VOICE_CHAT_MODEL}</dd>
        </dl>
      </section>
    </>
  );
}
