import { useEffect, useRef, useState } from "react";
import { Banner, Button, Icon, IconButton, Select } from "@speakkit/ui";
import type { DictationModelId, DictationStatus, HistoryItem } from "../../../shared/dictation/contract";
import type { DictationConfig } from "../../../shared/dictation/settings";
import { at as tr } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";
import { LANGUAGE_OPTIONS, clockText, dictation, timeText, versionsCapNote } from "../dictation";

/** The recording's bytes from the main process as a blob URL that lives only while the row is open. */
function useRecordingUrl(id: string) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    void dictation.historyAudio(id).then(
      (bytes) => {
        if (!live) return;
        if (!bytes) return setFailed(true);
        made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "audio/wav" }));
        setUrl(made);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  return { url, failed, setFailed };
}

/** Plays a kept recording: the bytes come from the main process and live in a blob URL only while the row is open. */
function Player({ id, durationMs, kept }: { id: string; durationMs: number; kept: string }) {
  const { url, failed, setFailed } = useRecordingUrl(id);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => setFailed(true));
    else a.pause();
  };
  return (
    <div className="dict-rec__player">
      <IconButton name={playing ? "player-pause" : "player-play"} variant="secondary" size={28} label={tr(playing ? "rp.pause" : "rp.play")} disabled={!url} onClick={toggle} />
      <input
        type="range"
        className="dict-rec__bar"
        aria-label={tr("rp.position")}
        min={0}
        max={Math.max(1, durationMs)}
        value={Math.min(at, durationMs)}
        disabled={!url}
        onChange={(e) => {
          if (audio.current) audio.current.currentTime = Number(e.target.value) / 1000;
          setAt(Number(e.target.value));
        }}
      />
      <span className="dict-rec__time">
        {clockText(at)} / {clockText(durationMs)}
      </span>
      <span className="dict-rec__kept">{kept}</span>
      {failed ? <span className="dict-rec__err">{tr("rp.cannotPlay")}</span> : null}
      {url ? (
        // eslint-disable-next-line jsx-a11y/media-has-caption -- a dictation recording has no captions; the text is the row itself
        <audio
          ref={audio}
          src={url}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setAt(e.currentTarget.currentTime * 1000)}
        />
      ) : null}
    </div>
  );
}

const modelName = (s: DictationStatus, id: string): string => s.models.find((m) => m.id === id)?.name ?? id;

/** The versions of one entry: what dictation made and what "Transcribe again" added. The text in use is the one marked. */
function Versions({ item, s }: { item: HistoryItem; s: DictationStatus }) {
  const versions = item.versions ?? [{ id: "v1", model: item.model ?? "", at: item.at, text: item.text, ms: 0 }];
  const current = item.version ?? versions[0]?.id;
  return (
    <div className="dict-rec__versions">
      <div className="dict-rec__vhead">
        <b>{tr("rp.versions")}</b>
        <span>{tr("rp.of", { i: versions.findIndex((v) => v.id === current) + 1, n: versions.length })}</span>
      </div>
      <ul aria-label={tr("rp.versions")}>
        {versions.map((v) => (
          <li key={v.id} className="dict-rec__version" data-version={v.id} data-current={v.id === current || undefined}>
            <span className="dict-rec__vtext">
              <b>{v.model ? modelName(s, v.model) : tr("rp.dictation")}</b>
              <span>
                {timeText(v.at)}
                {v.ms ? ` · ${(v.ms / 1000).toFixed(1)} s` : ""}
                {v.id !== current ? ` · ${v.text}` : ""}
              </span>
            </span>
            {v.id === current ? <span className="lm-badge dict-rec__inuse">{tr("rp.inUse")}</span> : <Button onClick={() => void dictation.historyUseVersion(item.id, v.id)}>{tr("rp.use")}</Button>}
          </li>
        ))}
      </ul>
      {versionsCapNote(versions.length) ? <p className="dict-rec__vnote">{versionsCapNote(versions.length)}</p> : null}
    </div>
  );
}

function failureText(s: DictationStatus, error: string | undefined, model: string): string {
  if (error === "model-missing") return tr("rp.notInstalled", { name: modelName(s, model) });
  if (error === "no-audio") return tr("rp.gone");
  if (error === "busy") return tr("rp.busy");
  return tr("rp.failed", { name: modelName(s, model) });
}

function AgainFailure({ text, missing, openDictation }: { text: string; missing: boolean; openDictation(): void }) {
  return (
    <Banner
      tone="error"
      role="alert"
      action={
        <>
          {missing ? <Button onClick={openDictation}>{tr("rp.openDictation")}</Button> : null}
          <Button onClick={() => void dictation.historyCancelRetranscribe()}>{tr("dp.dismiss")}</Button>
        </>
      }
    >
      {text} {tr("rp.firstKept")}
    </Banner>
  );
}

/** The language for one Transcribe again run: starts as the entry's language when the model knows it, else the dictation language, lists what the chosen model knows, and falls back to automatic detection when it does not know the pick. */
function useRunLanguage(s: DictationStatus, model: DictationModelId, heard: string | undefined) {
  const [chosen, setPicked] = useState<DictationConfig["language"]>();
  const known = s.models.find((m) => m.id === model)?.languages ?? [];
  const options = LANGUAGE_OPTIONS.filter((l) => l.value === "auto" || known.includes(l.value));
  const picked = chosen ?? options.find((l) => l.value === heard)?.value ?? s.settings.language;
  return [options.some((l) => l.value === picked) ? picked : "auto", setPicked, options] as const;
}

/** Transcribe again: pick a model, see it run, cancel it or read why it failed. The text in use never changes until a version is chosen. */
function Again({ item, s, openDictation }: { item: HistoryItem; s: DictationStatus; openDictation(): void }) {
  const [model, setModel] = useState<DictationModelId>(s.settings.model);
  const [language, setLanguage, spoken] = useRunLanguage(s, model, item.languageCode);
  const redo = s.redo?.id === item.id ? s.redo : undefined;
  const running = redo?.state === "running";
  const failure = redo?.state === "failed" ? failureText(s, redo.error, redo.model) : undefined;
  return (
    <div className="dict-rec__again">
      <div className="dict-rec__again-row">
        <Select
          label={tr("rp.model")}
          value={model}
          onChange={(m) => setModel(m as DictationModelId)}
          options={s.models.map((m) => ({ value: m.id, label: m.name }))}
          disabled={running}
        />
        <Select label={tr("rp.language")} value={language} onChange={(l) => setLanguage(l as DictationConfig["language"])} options={spoken} disabled={running} />
        {running ? (
          <>
            <span className="dict-rec__running" role="status">
              <Icon name="loader-2" size={16} className="lm-spin" /> {tr("rp.running", { name: modelName(s, redo.model) })}
            </span>
            <Button onClick={() => void dictation.historyCancelRetranscribe()}>{tr("vp.cancel")}</Button>
          </>
        ) : (
          <Button iconLeft="refresh" onClick={() => void dictation.historyRetranscribe(item.id, model, language)}>
            {tr("rp.again")}
          </Button>
        )}
        <span className="dict-rec__spacer" />
        <Button variant="danger" iconLeft="trash" disabled={running} onClick={() => void dictation.historyDeleteRecording(item.id)}>
          {tr("rp.deleteRec")}
        </Button>
      </div>
      {failure ? <AgainFailure text={failure} missing={redo?.error === "model-missing"} openDictation={openDictation} /> : null}
    </div>
  );
}

/** The part of an entry that opens: the recording, the model, the versions and Transcribe again. */
export function RecordingPanel({ item, s, kept, openDictation }: { item: HistoryItem; s: DictationStatus; kept: string; openDictation(): void }) {
  const model = item.model ? modelName(s, item.model) : "";
  return (
    <div className="dict-rec" data-testid="recording-panel">
      <Player id={item.id} durationMs={item.durationMs} kept={kept} />
      <p className="dict-rec__meta">{[model, item.app].filter(Boolean).join(" · ")}</p>
      <Versions item={item} s={s} />
      <Again item={item} s={s} openDictation={openDictation} />
    </div>
  );
}
