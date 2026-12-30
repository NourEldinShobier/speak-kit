import { useRef, useState } from "react";
import { Select, SettingRow } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { activeLocale, at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";
import "../../../shared/i18n/packs/main";
import { patchDictation } from "./api";
import { HotkeyRecorder } from "./HotkeyRecorder";
import { LANGUAGE_OPTIONS } from "./model";

const NONE = "none";

/** A second language with its own key, on Dictation > More options and on the Shortcuts page. */
export function SecondLanguageRow({ s, confirm }: { s: DictationStatus; confirm?: (hotkey: string) => Promise<boolean> }) {
  const c = s.settings;
  const [problem, setProblem] = useState<string | null>(null);
  const keys = useRef<HTMLDivElement>(null);
  const model = s.models.find((m) => m.id === c.model);
  const spoken = LANGUAGE_OPTIONS.filter((l) => l.value !== "auto" && l.value !== "keyboard");
  const known = spoken.filter((l) => !model || model.languages.includes(l.value));
  const chosen = c.secondLanguage;
  const unsupported = chosen !== "" && !known.some((l) => l.value === chosen);
  const chosenName = chosen ? (new Intl.DisplayNames([activeLocale()], { type: "language" }).of(chosen) ?? chosen) : "";
  const red = problem ?? (unsupported ? `${at("hud.secondUnsupported", { language: chosenName })} ${at("dp.secondOther")}` : null);
  const half = (chosen === "") !== (c.secondLanguageHotkey === "");
  return (
    <SettingRow
      className="lm-row--control dp-second"
      label={at("dp.second")}
      description={
        <span className={red ? "dp-second__problem" : undefined} aria-live="polite">
          {red ?? at(half ? "dp.secondBoth" : "dp.secondSub")}
        </span>
      }
      control={
        <div className="dp-second__controls">
          <Select
            label={at("dp.second")}
            value={chosen || NONE}
            onChange={(v) => void patchDictation(v === NONE ? { secondLanguage: "", secondLanguageHotkey: "" } : { secondLanguage: v as typeof c.secondLanguage })}
            options={[{ value: NONE, label: at("dp.secondNone") }, ...known]}
            renderValue={() => chosenName || at("dp.secondChoose")}
          />
          <div ref={keys}>
            <HotkeyRecorder
              slot="second"
              label={at("dp.second")}
              value={c.secondLanguageHotkey}
              status={s}
              save={(secondLanguageHotkey) => patchDictation({ secondLanguageHotkey })}
              {...(confirm ? { confirmAdvanced: confirm } : {})}
              onProblem={setProblem}
              onRecording={(on) => {
                // The recorder swaps its buttons out while it listens; put focus back on the one that started it.
                if (!on) requestAnimationFrame(() => keys.current?.querySelector("button")?.focus());
              }}
            />
          </div>
        </div>
      }
    />
  );
}
