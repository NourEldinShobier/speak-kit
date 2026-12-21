import { useMemo, useState } from "react";
import { Select } from "@speakkit/ui";
import { SPOKEN_LANGUAGE_CODES, SPOKEN_LANGUAGE_LABELS } from "../../../shared/speech-models/config";
import { useT } from "../../i18n";

const QUICK = ["keyboard", "en", "de", "ar", "fr", "es"] as const;
const OTHER = "__other";

/** Language choice: a short list, then "Other language" which opens a searchable list of every spoken language. */
export function LanguageSelect({ value, onChange }: { value: string; onChange(language: string): void }) {
  const { t } = useT();
  const [other, setOther] = useState(false);
  const [q, setQ] = useState("");
  const name = (c: string) => (c === "keyboard" ? t("setup.langKeyboardOption") : (SPOKEN_LANGUAGE_LABELS[c] ?? c));
  const quick: readonly string[] = QUICK;
  const shown = quick.includes(value) ? [...QUICK] : [...QUICK, value];
  const options = [...shown.map((c) => ({ value: c, label: name(c) })), { value: OTHER, label: t("setup.langOther") }];
  const matches = useMemo(() => SPOKEN_LANGUAGE_CODES.filter((c) => name(c).toLowerCase().includes(q.trim().toLowerCase())), [q, t]); // eslint-disable-line react-hooks/exhaustive-deps -- name() reads only t
  return (
    <div className="sk-lang">
      <Select
        label={t("setup.language")}
        value={other ? OTHER : value}
        options={options}
        onChange={(v) => (v === OTHER ? setOther(true) : (setOther(false), onChange(v)))}
      />
      {other && (
        <div className="sk-lang__list" onKeyDown={(e) => e.key === "Escape" && (setOther(false), setQ(""))}>
          <input className="sk-lang__search" type="search" autoFocus aria-label={t("setup.langSearch")} placeholder={t("setup.langSearch")} value={q} onChange={(e) => setQ(e.target.value)} />
          <ul role="listbox" aria-label={t("setup.language")}>
            {matches.length === 0 && <li className="sk-lang__none">{t("setup.langNone")}</li>}
            {matches.map((c) => (
              <li key={c} role="option" aria-selected={c === value}>
                <button type="button" onClick={() => (onChange(c), setOther(false), setQ(""))}>
                  {name(c)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
