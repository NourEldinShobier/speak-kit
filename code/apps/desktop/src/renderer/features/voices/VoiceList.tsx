import { useState, type Dispatch, type ReactNode } from "react";
import { Banner, Button, EmptyState, Icon, IconButton, Select } from "@speakkit/ui";
import type { Voice } from "@speakkit/protocol";
import type { AppState } from "../../../shared/ipc";
import { change } from "../../change";
import { useT } from "../../i18n";
import { usePlayer } from "../../pages";
import { cleanError } from "../../ui";
import { filterVoices, previewText, splitVoices, voiceLine, type initVoices, type voicesReducer } from "./model";

type State = ReturnType<typeof initVoices>;
type VoicesDispatch = Dispatch<Parameters<typeof voicesReducer>[1]>;

interface RowProps {
  voice: Voice;
  isDefault: boolean;
  playing: boolean;
  failed: boolean;
  onPreview(): void;
  onUse(): void;
}

function VoiceRow({ voice: v, isDefault, playing, failed, onPreview, onUse }: RowProps) {
  const { t } = useT();
  return (
    <li className="vo-row" data-voice={v.id}>
      <IconButton
        className="vo-play"
        round
        size={32}
        name={playing ? "player-pause" : "player-play"}
        label={t(playing ? "v.stopAria" : "v.previewAria", { name: v.name })}
        aria-pressed={playing}
        onClick={onPreview}
      />
      <div className="vo-row__body">
        <p className="vo-row__name">{v.name}</p>
        {failed ? (
          <p className="vo-row__sub vo-row__sub--error" role="alert">
            {t("v.failed")}
          </p>
        ) : (
          <p className="vo-row__sub">{voiceLine(v)}</p>
        )}
      </div>
      <span className="vo-row__state" role="status">
        {playing ? t("v.sampling") : ""}
      </span>
      {isDefault ? (
        <span className="vo-default">
          <Icon name="check" size={16} />
          {t("v.default")}
        </span>
      ) : (
        <Button aria-label={t("v.useNamed", { name: v.name })} onClick={onUse}>
          {t("v.use")}
        </Button>
      )}
    </li>
  );
}

/** Five placeholder rows while main gets the list. */
function Skeleton() {
  return (
    <div className="vo-tray" aria-hidden>
      <ul className="vo-card">
        {[1, 2, 3, 4, 5].map((i) => (
          <li key={i} className="vo-row vo-skel">
            <i />
            <div className="vo-row__body">
              <b />
              <b />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Cards of voice rows, with the preview and "Use" state they share. */
function useVoiceRows(s: AppState) {
  const { playing, error, toggle } = usePlayer();
  const [last, setLast] = useState("");
  const [saveError, setSaveError] = useState("");
  const rows = (voices: Voice[]) => (
    <ul className="vo-card">
      {voices.map((v) => (
        <VoiceRow
          key={v.id}
          voice={v}
          isDefault={v.id === s.config.voice}
          playing={playing === v.id}
          failed={!!error && last === v.id && playing !== v.id}
          onPreview={() => {
            setLast(v.id);
            void toggle(v.id, previewText(v.name));
          }}
          onUse={() => {
            setSaveError("");
            change({ voice: v.id }).catch((e) => setSaveError(cleanError(e)));
          }}
        />
      ))}
    </ul>
  );
  return { rows, saveError };
}

interface MoreProps {
  more: Voice[];
  st: State;
  dispatch: VoicesDispatch;
  rows(voices: Voice[]): ReactNode;
  open: boolean;
  onToggle(): void;
}

function MoreVoices({ more, st, dispatch, rows, open, onToggle }: MoreProps) {
  const { t } = useT();
  const accents = [
    { value: "all", label: t("v.allAccents") },
    { value: "en-US", label: t("v.f.en-US") },
    { value: "en-GB", label: t("v.f.en-GB") },
  ];
  return (
    <div className="vo-tray">
      <button type="button" className="vo-card vo-more" aria-expanded={open} onClick={onToggle}>
        <span className="vo-row__body">
          <span className="vo-row__name">{t("v.more")}</span>
          <span className="vo-row__sub">{t("v.moreSub", { n: more.length })}</span>
        </span>
        <Icon name="chevron-down" size={16} />
      </button>
      {open && (
        <>
          <div className="vo-accent">
            <Select label={t("v.accent")} value={st.accent || "all"} options={accents} onChange={(v) => dispatch({ type: "accent", accent: v === "all" ? "" : (v as Voice["lang"]) })} />
          </div>
          {rows(filterVoices(more, "", st.accent))}
        </>
      )}
    </div>
  );
}

/** The recommended voices, the rest behind "More voices", or the search results. */
export function VoiceList({ s, st, dispatch }: { s: AppState; st: State; dispatch: VoicesDispatch }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const { rows, saveError } = useVoiceRows(s);
  const failure = saveError || st.error;
  const banner = failure ? <Banner tone="error">{failure}</Banner> : null;
  if (!st.loaded) return st.error ? banner : <Skeleton />;
  if (st.voices.length === 0)
    return (
      <EmptyState icon="microphone" title={t("v.empty")}>
        {t("v.emptyBody")}
      </EmptyState>
    );
  const { top, more } = splitVoices(st.voices, s.config.voice);
  const found = st.query ? filterVoices(st.voices, st.query) : null;
  if (found)
    return (
      <>
        {banner}
        {found.length ? (
          <div className="vo-tray" data-testid="voices">
            {rows(found)}
          </div>
        ) : (
          <EmptyState icon="search" title={t("v.noMatch")} />
        )}
      </>
    );
  return (
    <>
      {banner}
      <section data-testid="voices">
        <h2 className="vo-title">{t("v.recommended")}</h2>
        <div className="vo-tray">{rows(top)}</div>
      </section>
      {more.length > 0 && <MoreVoices more={more} st={st} dispatch={dispatch} rows={rows} open={open} onToggle={() => setOpen(!open)} />}
    </>
  );
}
