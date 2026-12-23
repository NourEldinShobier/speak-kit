import { useCallback, useEffect, useState } from "react";
import { VOICE_CHAT_COMPANIES, VOICE_CHAT_PROVIDER_INFO, type VoiceChatCompany, type VoiceChatProvider } from "@speakkit/protocol";
import { Button, SettingRow, StatusPill } from "@speakkit/ui";
import { usePort, useToken, type SectionProps } from "../settings";
import { send } from "../../shared/client";
import { openUrl, siteSettingsUrl } from "../../shared/links";
import { forgetVoiceConsent, onVoiceConsent, voiceConsents } from "../../shared/voice-consent";
import { Card, PageHead } from "../../shared/ui";
import { voiceStatus } from "./mint";

const keyStateOf = (r: Awaited<ReturnType<typeof voiceStatus>>): KeyState => {
  if (r.ok) return r.hasKey ? "key" : "no-key";
  return r.problem === "unpaired" ? "unpaired" : "down";
};

type KeyState = "checking" | "key" | "no-key" | "down" | "unpaired";
type MicState = "granted" | "prompt" | "denied" | "unknown";

/** The model chosen in the app and whether it has a key for it; asked again when the user comes back to this tab (they add the key in the app). */
function useKeyState(port: number, token: string): { key: KeyState; provider: VoiceChatProvider | undefined } {
  const [state, setState] = useState<{ key: KeyState; provider: VoiceChatProvider | undefined }>({ key: "checking", provider: undefined });
  const check = useCallback(async () => {
    const r = await voiceStatus({ fetch: (i, init) => fetch(i, init), port, token });
    setState({ key: keyStateOf(r), provider: r.ok ? r.provider : undefined });
  }, [port, token]);
  useEffect(() => {
    void check();
    const on = () => !document.hidden && void check();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [check]);
  return state;
}

/** The microphone permission of this extension, as Chrome has it. */
function useMic(): [MicState, () => Promise<void>] {
  const [state, setState] = useState<MicState>("unknown");
  const read = useCallback(async () => {
    try {
      const p = await navigator.permissions.query({ name: "microphone" as PermissionName });
      setState(p.state);
      p.onchange = () => setState(p.state);
    } catch {
      setState("unknown");
    }
  }, []);
  useEffect(() => void read(), [read]);
  const ask = useCallback(async () => {
    try {
      (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
    } catch {
      /* blocked: the state below says so */
    }
    await read();
  }, [read]);
  return [state, ask];
}

/** The companies the user agreed to on the first-use card; follows changes made on a page while this one is open. */
function useConsent(): VoiceChatCompany[] {
  const [given, setGiven] = useState<VoiceChatCompany[]>([]);
  useEffect(() => {
    void voiceConsents().then(setGiven, () => setGiven([]));
    return onVoiceConsent(setGiven);
  }, []);
  return given;
}

const KEY_PILL: Record<KeyState, { tone: "green" | "orange" | "red" | "neutral"; text: string }> = {
  checking: { tone: "neutral", text: "Checking" },
  key: { tone: "green", text: "Key added" },
  "no-key": { tone: "orange", text: "No key" },
  down: { tone: "red", text: "App not running" },
  unpaired: { tone: "red", text: "Not paired" },
};
/** `name` is the company of the chosen model. */
const keyText = (key: KeyState, name: string) =>
  ({
    checking: "Asking the Speak Kit app.",
    key: `Your ${name} API key is stored in the Speak Kit app. The extension never sees it.`,
    "no-key": `Add your ${name} API key in the Speak Kit app. It is kept encrypted on this computer.`,
    down: "Start the Speak Kit app to see whether a key is added.",
    unpaired: "Pair the extension with the app on the General page first.",
  })[key];
const MIC_PILL: Record<MicState, { tone: "green" | "red" | "neutral"; text: string }> = {
  granted: { tone: "green", text: "Allowed" },
  denied: { tone: "red", text: "Blocked" },
  prompt: { tone: "neutral", text: "Not asked yet" },
  unknown: { tone: "neutral", text: "Not asked yet" },
};
const MIC_TEXT: Record<MicState, string> = {
  granted: "Allowed. Speak Kit listens only while a conversation is open.",
  prompt: "Chrome asks the first time you talk to a page.",
  denied: "Blocked. Allow the microphone for Speak Kit in Chrome's site settings.",
  unknown: "Chrome asks the first time you talk to a page.",
};

const companyName = (c: VoiceChatCompany) => Object.values(VOICE_CHAT_PROVIDER_INFO).find((p) => p.company === c)!.companyName;

/** The first-use agreements of the conversation card: shown while they stand, with the way to take them back. */
function ConsentCard() {
  const given = useConsent();
  const consent = given.length > 0;
  return (
    <Card title="Consent" id="vc-consent-h">
      <SettingRow
        label="First-use agreement"
        description={
          consent
            ? `You agreed to send your voice, the page address and the page text to ${VOICE_CHAT_COMPANIES.filter((c) => given.includes(c))
                .map(companyName)
                .join(" and ")}. Forgetting it shows the first-use card again before the next conversation.`
            : "Not given yet. A card explains what is sent before your first conversation with a company."
        }
        control={
          <>
            <StatusPill tone={consent ? "green" : "neutral"} data-sk="voicechat-consent">
              {consent ? "Agreed" : "Not asked yet"}
            </StatusPill>
            <Button variant="secondary" disabled={!consent} onClick={() => void forgetVoiceConsent()}>
              Forget voice chat consent
            </Button>
          </>
        }
      />
    </Card>
  );
}

function MicCard() {
  const [mic, allow] = useMic();
  return (
    <Card title="Microphone" id="vc-mic-h">
      <SettingRow
        label="Microphone access"
        description={MIC_TEXT[mic]}
        control={
          <>
            <StatusPill tone={MIC_PILL[mic].tone} data-sk="voicechat-mic">
              {MIC_PILL[mic].text}
            </StatusPill>
            {mic === "prompt" && (
              <Button variant="secondary" onClick={() => void allow()}>
                Allow microphone
              </Button>
            )}
            <Button variant="secondary" onClick={() => void openUrl(siteSettingsUrl())}>
              Manage in Chrome
            </Button>
          </>
        }
      />
    </Card>
  );
}

export function VoiceChatSection({ saved }: SectionProps) {
  const { token } = useToken();
  const port = usePort();
  const { key, provider } = useKeyState(port, token);
  const model = provider && VOICE_CHAT_PROVIDER_INFO[provider];
  const company = model?.companyName ?? "voice provider";
  return (
    <>
      <PageHead
        title="Voice chat"
        desc={`Talk to a web page. Your voice and the page text go to ${model?.companyName ?? "the company you choose in the app"}; Speak Kit has no server and stores nothing.`}
        saved={saved}
      />
      <Card title={model ? `${model.companyName}, ${model.name}` : "Voice model"} id="vc-key-h">
        <SettingRow
          label="API key"
          description={keyText(key, company)}
          control={
            <>
              <StatusPill tone={KEY_PILL[key].tone} data-sk="voicechat-key">
                {KEY_PILL[key].text}
              </StatusPill>
              <Button variant="secondary" onClick={() => void send({ t: "open-app" })}>
                Open Speak Kit settings
              </Button>
            </>
          }
        />
      </Card>
      <ConsentCard />
      <MicCard />
    </>
  );
}
