import { SettingRow, Toggle } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { patchDictation } from "../dictation-bridge";
import { cleanupRows } from "./model";

/** The clean-up switches after the text is heard, with the language rules for the dictation language. They apply to every writing style. */
export function Cleanup({ s }: { s: DictationStatus }) {
  const rows = cleanupRows(s.settings.language);
  const c = s.settings.cleanup;
  return (
    <div className="lm-card">
      {rows.map((r) => (
        <SettingRow
          key={r.key}
          label={r.label}
          description={
            <>
              {r.unavailable ?? r.description}
              {r.scope ? <span className="cleanup-scope">{r.scope}</span> : null}
            </>
          }
          control={
            <span className="cleanup-ctl">
              <Toggle aria-label={r.label} checked={!r.unavailable && c[r.key]} disabled={!!r.unavailable} onChange={(on) => void patchDictation({ cleanup: { ...c, [r.key]: on } })} />
            </span>
          }
        />
      ))}
    </div>
  );
}
