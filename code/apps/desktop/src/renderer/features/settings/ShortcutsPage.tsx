import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Banner, Button, Kbd, Modal, SettingRow, SettingsSection } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import type { DesktopError } from "../../../shared/errors";
import { errorText } from "../../../shared/error-text";
import { recordKey, showAccelerator, SHORTCUT_IDS, type ShortcutId } from "../../../shared/shortcuts";
import { useT, type Translator } from "../../i18n";
import { api, Page } from "../../ui";
import { resetShortcuts } from "../../change";
import { useDictation } from "../dictation-bridge";
import { KeyboardMap } from "./AccessibilityPage";
import { rowAttr } from "./focus";
import { IconRow } from "./IconRow";
import "../../../shared/i18n/packs/settings";
import "./pages.css";

// The key recorders and their styles come with the Dictation code, loaded on first use.
const DictationKeyRows = lazy(() => import("../dictation").then((m) => ({ default: m.DictationKeyRows })));

const Keys = ({ accelerator, platform, scope }: { accelerator: string; platform: string; scope: "app" | "global" }) => (
  <span className="sk-keys">
    {showAccelerator(accelerator, platform, scope)
      .split("+")
      .map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
  </span>
);

interface Problem {
  id: ShortcutId;
  text: string;
  accelerator?: string;
  suggestion?: string | null | undefined;
}

type Conflict = AppState["shortcuts"]["conflicts"][ShortcutId];

const clashText = (t: Translator["t"], c: NonNullable<Conflict>) => t(c.reason === "taken" ? "shortcuts.taken" : "shortcuts.clash", { keys: c.accelerator });

/** The message under a row: the last attempt on that row, else the clash found when the shortcuts were registered. */
function problemFor(t: Translator["t"], row: { id: ShortcutId; attempt: Problem | null; clash: Conflict }): Problem | null {
  const { id, attempt, clash } = row;
  if (attempt?.id === id) return attempt;
  return clash ? { id, text: clashText(t, clash), accelerator: clash.accelerator, suggestion: clash.suggestion } : null;
}

/** Sets a shortcut through the settings registry; null when it was set, else what went wrong and the alternative the system offers. */
async function setShortcut(id: ShortcutId, accelerator: string): Promise<Problem | null> {
  const r = await api.applySettings({ [`shortcuts.${id}`]: accelerator });
  if (r.ok) return null;
  if (r.shortcut) return { id, text: errorText(r.shortcut.error), accelerator, suggestion: r.shortcut.conflict?.suggestion };
  return { id, text: r.message, accelerator };
}

/** Listens for the new keys while a row is recording; Esc cancels, an unusable combination is reported, a good one is applied. */
function useRecorder(
  recording: ShortcutId | null,
  on: { cancel: () => void; invalid: (id: ShortcutId, reason: DesktopError) => void; accept: (id: ShortcutId, accelerator: string) => void },
  platform: string,
) {
  const { cancel, invalid, accept } = on;
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const r = recordKey(e, platform);
      if (r.kind === "cancel") cancel();
      else if (r.kind === "invalid") invalid(recording, r.reason);
      else if (r.kind === "accelerator") accept(recording, r.accelerator);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, cancel, invalid, accept, platform]);
}

const ROW_ICON = { "read-selection": "book", "open-app": "app-window", "play-pause": "player-play" } as const;

interface RowProps {
  s: AppState;
  id: ShortcutId;
  recording: boolean;
  problem: Problem | null;
  onChange: () => void;
  onUse: (accelerator: string) => void;
}

function ShortcutRow({ s, id, recording, problem, onChange, onUse }: RowProps) {
  const { t } = useT();
  const name = t(`shortcut.${id}.title`);
  return (
    <div data-shortcut={id} {...rowAttr(`shortcuts/${id}`)}>
      <IconRow
        icon={ROW_ICON[id]}
        tint={id === "read-selection" ? "purple" : "blue"}
        label={name}
        description={t(`shortcut.${id}.description`)}
        control={
          <div className="sk-row-actions">
            {recording ? (
              <span className="sk-rec" role="status" data-testid="recording">
                {t("shortcuts.pressNew")} <Kbd small>Esc</Kbd> {t("shortcuts.toCancel")}
              </span>
            ) : s.shortcuts.bindings[id] ? (
              <Keys accelerator={s.shortcuts.bindings[id]} platform={s.platform} scope="global" />
            ) : (
              <span className="sk-note">{t("s.keys.notSet")}</span>
            )}
            <Button aria-label={t("shortcuts.changeLabel", { name })} onClick={onChange}>
              {recording ? t("shortcuts.cancel") : t(s.shortcuts.bindings[id] ? "shortcuts.change" : "shortcuts.set")}
            </Button>
          </div>
        }
      />
      {problem && (
        <div className="sk-pad" data-testid="shortcut-problem">
          <Banner
            tone="warning"
            title={problem.text}
            action={problem.suggestion ? <Button onClick={() => onUse(problem.suggestion!)}>{t("shortcuts.use", { keys: problem.suggestion })}</Button> : undefined}
          >
            {t("shortcuts.clashBody")}
          </Banner>
        </div>
      )}
    </div>
  );
}

/** Settings > Shortcuts: global Ctrl+Alt keys with a recorder; a clash is named and offers one alternative, never a silent override. */
export function ShortcutsPage({ s }: { s: AppState }) {
  const { t } = useT();
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [attempt, setAttempt] = useState<Problem | null>(null);

  const apply = useCallback(async (id: ShortcutId, accelerator: string) => setAttempt(await setShortcut(id, accelerator)), []);
  const recorder = useMemo(
    () => ({
      cancel: () => setRecording(null),
      invalid: (id: ShortcutId, reason: DesktopError) => setAttempt({ id, text: errorText(reason) }),
      accept: (id: ShortcutId, accelerator: string) => {
        setRecording(null);
        void apply(id, accelerator);
      },
    }),
    [apply],
  );
  useRecorder(recording, recorder, s.platform);
  const dictation = useDictation();
  const [asking, setAsking] = useState(false);
  const toggle = (id: ShortcutId) => {
    if (recording !== id) setAttempt(null);
    setRecording(recording === id ? null : id);
  };

  return (
    <Page title={t("shortcuts.title")} lead={t("shortcuts.lead")}>
      <SettingsSection title={t("shortcuts.title")}>
        {dictation && (
          <Suspense fallback={null}>
            <DictationKeyRows s={dictation} />
          </Suspense>
        )}
        {SHORTCUT_IDS.map((id) => (
          <ShortcutRow
            key={id}
            s={s}
            id={id}
            recording={recording === id}
            problem={problemFor(t, { id, attempt, clash: s.shortcuts.conflicts[id] })}
            onChange={() => toggle(id)}
            onUse={(acc) => apply(id, acc)}
          />
        ))}
        <SettingRow
          className="lm-row--control"
          label={t("s.keys.resetLabel")}
          description={t("s.keys.resetBody")}
          control={<Button onClick={() => setAsking(true)}>{t("shortcuts.resetAll")}</Button>}
        />
      </SettingsSection>
      <KeyboardMap />
      <Modal
        open={asking}
        onClose={() => setAsking(false)}
        title={t("s.keys.resetTitle")}
        width={400}
        footer={
          <>
            <Button data-autofocus onClick={() => setAsking(false)}>
              {t("shortcuts.cancel")}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setAsking(false);
                void resetShortcuts();
              }}
            >
              {t("shortcuts.resetAll")}
            </Button>
          </>
        }
      >
        <p>{t("s.keys.resetBody")}</p>
      </Modal>
    </Page>
  );
}
