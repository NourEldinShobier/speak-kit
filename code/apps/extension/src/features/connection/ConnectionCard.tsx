import { useEffect, useRef, useState } from "react";
import { Icon, Button, StatusPill } from "@speakkit/ui";
import { maskToken, usePaired, usePort } from "../settings";
import { send, type HealthResult } from "../../shared/client";
import { ConnAlert } from "./ConnAlert";
import { usePairing } from "./auto-pair";
import { engineText } from "./errors";
import { connState } from "./hooks";
import { LINKS, openUrl } from "../../shared/links";

interface Props {
  health: HealthResult | null;
  refresh: () => Promise<HealthResult>;
  token: string;
  setToken: (t: string) => void;
}

type ConnState = ReturnType<typeof connState>;
type Connected = Extract<HealthResult, { ok: true }>;

const STATUS_TEXT: Record<Exclude<ConnState, "ok">, { title: string; sub: string; chip: string; tone: "neutral" | "orange" | "red" }> = {
  token: { title: "Pairing token rejected", sub: "This browser's token doesn't match the app.", chip: "Not paired", tone: "red" },
  offline: { title: "Speak Kit isn't running", sub: "Open the app and this page connects by itself.", chip: "Not running", tone: "orange" },
  checking: { title: "Checking connection", sub: "Looking for Speak Kit on this computer.", chip: "Checking", tone: "neutral" },
};

/** The text of the status line; `ok` is the health answer when connected. */
function statusText(st: ConnState, ok: Connected | null) {
  if (!ok) return STATUS_TEXT[st === "ok" ? "checking" : st];
  const { state, progress } = ok.health.engine;
  const sub = state === "ready" ? "Paired automatically on this computer. Nothing to copy or paste." : engineText(state, progress);
  return { title: "Connected to Speak Kit", sub, chip: "Connected", tone: "green" as const };
}

/** The pairing step: the saved token shows masked; a pasted one is saved when the field is left or Enter is pressed, then the connection is tested. */
function useTokenEditor({ token, setToken, test, rejected }: { token: string; setToken: (t: string) => void; test: () => Promise<void>; rejected: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (rejected) ref.current?.focus();
  }, [rejected]);
  const commit = async () => {
    const v = (draft ?? "").trim();
    setDraft(null);
    if (v && v !== token) {
      setToken(v);
      await test();
    }
  };
  // A rejected token shows an empty, focused field waiting for the new one.
  const value = draft ?? (rejected ? "" : maskToken(token));
  return { ref, setDraft, value, draft, commit };
}

interface StatusProps {
  st: ConnState;
  ok: Connected | null;
  busy: boolean;
  onTest: () => void;
  refresh: () => Promise<HealthResult>;
}

function TestButton({ busy, onTest }: Pick<StatusProps, "busy" | "onTest">) {
  return (
    <Button size="sm" iconLeft="refresh" onClick={onTest} disabled={busy}>
      {busy ? "Testing…" : "Test connection"}
    </Button>
  );
}

function ConnStatus(p: StatusProps) {
  const { title, sub, chip, tone } = statusText(p.st, p.ok);
  const [launching, setLaunching] = useState(false);
  const launch = async () => {
    setLaunching(true);
    try {
      await send({ t: "launch-app" });
      await p.refresh();
    } finally {
      setLaunching(false);
    }
  };
  return (
    <div className="op-conn" data-state={p.st}>
      <div className="op-conn-l">
        <div className="op-conn-t" role="status">
          {title}
        </div>
        <div className="op-conn-s">{sub}</div>
      </div>
      <div className="op-conn-r">
        <StatusPill tone={tone}>{chip}</StatusPill>
        {p.st === "offline" ? (
          <Button size="sm" variant="primary" loading={launching} onClick={launch}>
            Open Speak Kit
          </Button>
        ) : (
          <TestButton busy={p.busy} onTest={p.onTest} />
        )}
      </div>
    </div>
  );
}

function TokenField({ token, rejected, editor }: { token: string; rejected: boolean; editor: ReturnType<typeof useTokenEditor> }) {
  const paired = usePaired() && !!token;
  return (
    <div className="op-field">
      <label className="lm-field__label" htmlFor="token">
        Pairing token
      </label>
      <p>Copy it from Speak Kit &gt; Settings &gt; Browser integration and paste it here. It keeps other websites from using your voice engine.</p>
      <div className="lm-field">
        <div className={`lm-input ${rejected ? "is-error" : ""}`}>
          <input
            id="token"
            ref={editor.ref}
            className="lm-input__field"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste the token here"
            aria-invalid={rejected}
            value={editor.value}
            onFocus={(e) => {
              if (editor.draft === null && token) e.currentTarget.select();
            }}
            onChange={(e) => editor.setDraft(e.target.value)}
            onBlur={editor.commit}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </div>
        {paired && !rejected && <div className="lm-field__hint">Paired automatically from the desktop app</div>}
        {rejected && <div className="lm-field__error">Token rejected. Copy a new one from Speak Kit &gt; Settings &gt; Browser integration.</div>}
      </div>
    </div>
  );
}

/** Options "Desktop app connection": status, test, open/download the app and the pairing token. */
const PAIR_WHY = {
  declined: "The desktop app declined the pairing request.",
  "not-pairing": "Open Pair a browser in the desktop app, then check again.",
  unavailable: "The desktop app did not answer. Enter the token below.",
  "bad-reply": "The desktop app sent an unexpected reply. Enter the token below.",
} as const;

export function ConnectionCard({ health, refresh, token, setToken }: Props) {
  const st = connState(health);
  const pairFail = usePairing(health, refresh);
  const port = usePort();
  const [busy, setBusy] = useState(false);
  const test = async () => {
    setBusy(true);
    try {
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const rejected = st === "token";
  const editor = useTokenEditor({ token, setToken, test, rejected });
  return (
    <section className="op-sec" aria-labelledby="conn-h">
      <h2 id="conn-h">Connection</h2>
      <div className="lm-card op-card">
        <ConnStatus st={st} ok={st === "ok" && health?.ok ? health : null} busy={busy} onTest={test} refresh={refresh} />
        {st === "token" && <ConnAlert st={st} port={port} health={health} />}
        {st === "offline" && (
          <details className="op-pair">
            <summary>
              <span>
                Details<small>Connection refused on 127.0.0.1</small>
              </span>
              <Icon name="chevron-down" size={16} />
            </summary>
            <ConnAlert st={st} port={port} health={health} />
            <div className="op-conn-r">
              <Button size="sm" iconLeft="download" onClick={() => openUrl(LINKS.download)}>
                Download app
              </Button>
              <TestButton busy={busy} onTest={test} />
            </div>
          </details>
        )}
        {st !== "ok" && (
          <details className="op-pair" open={rejected}>
            <summary>
              <span>Manual pairing</span>
              <Icon name="chevron-down" size={16} />
            </summary>
            {pairFail && <p className="op-pair-why">{PAIR_WHY[pairFail]}</p>}
            <TokenField token={token} rejected={rejected} editor={editor} />
          </details>
        )}
      </div>
    </section>
  );
}
