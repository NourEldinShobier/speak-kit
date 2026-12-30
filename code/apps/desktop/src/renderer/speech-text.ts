import { report } from "./log-forward";
import { SPOKEN_LANGUAGE_LABELS } from "../shared/speech-models/config";
import { activeLocale, at } from "../shared/i18n";
import "../shared/i18n/packs/speech";
import type { AccuracyFigure, ModelCard, SpeechModelsView, WriterCard } from "../shared/speech-models/contract";

export const KEYBOARD_LANGUAGE_LABEL = "Follow keyboard";

/** A language's name in the interface language (the system's own names); English keeps the app's labels, and a code the system does not know falls back to them. */
export function languageName(code: string): string {
  if (code === "keyboard") return activeLocale() === "en" ? KEYBOARD_LANGUAGE_LABEL : at("setup.langKeyboardOption");
  const label = SPOKEN_LANGUAGE_LABELS[code] ?? code;
  if (activeLocale() === "en" || code === "auto") return label;
  try {
    return new Intl.DisplayNames([activeLocale()], { type: "language" }).of(code) ?? label;
  } catch (e) {
    report("error", e, { source: `language name ${code}` });
    return label;
  }
}

/** "574 MB", "1.2 GB". File size, never memory. */
export function sizeText(bytes: number): string {
  if (bytes >= 1e9) return at("st.gb", { n: (bytes / 1e9).toFixed(1) });
  return at("st.mb", { n: String(Math.round(bytes / 1e6)) });
}

/** The figure of one language, or undefined when the model was not run on it. */
export const figureIn = (c: ModelCard, language: string): AccuracyFigure | undefined => c.accuracy?.find((f) => f.language === language);

/** The figure shown on a card: the language asked for when the model was run on it, else English, else any. */
const shownFigure = (c: ModelCard, language: string): AccuracyFigure | undefined => figureIn(c, language) ?? figureIn(c, "en") ?? c.accuracy?.[0];

/** "About 1 wrong word in 25 (English test)" or, when the sample had none, "No wrong word in 79 test words (English test)". */
export function figureText(f: AccuracyFigure, short = false): string {
  const test = at("st.test", { lang: languageName(f.language) });
  if (f.wrong === 0) return at("st.figNone", { of: String(f.of), test });
  return at(short ? "st.figShort" : "st.figSome", { n: String(Math.round(f.of / f.wrong)), test });
}

/** "About 1 wrong word in 25 (English test)". The test language is always named, so figures of different languages are never lined up on one scale. */
export function accuracyText(c: ModelCard, language = "en", short = false): string {
  const f = shownFigure(c, language);
  return f ? figureText(f, short) : at("st.notMeasured");
}

/** Strictly one language, for the compare table: a model that was not run on it says so. */
export function accuracyIn(c: ModelCard, language: string): string {
  const f = figureIn(c, language);
  return f ? figureText(f) : at("st.notMeasuredIn", { lang: languageName(language) });
}

/** Share of words heard right in the test recordings: the length of the accuracy bar. */
export function accuracyPercent(c: ModelCard, language = "en"): number | undefined {
  const f = shownFigure(c, language);
  return f ? Math.round((1 - f.wrong / f.of) * 100) : undefined;
}

/** Share of a ten second sentence's time that is saved: the length of the speed bar (2 seconds is 80, 10 or more is 0). */
export const speedPercent = (c: ModelCard): number | undefined => (c.speedSeconds === undefined ? undefined : Math.round(Math.min(1, Math.max(0, 1 - c.speedSeconds / 10)) * 100));

/** "Under a second" / "About 2.5 seconds" / "About 90 seconds": whole seconds from ten up. */
export const secondsText = (n: number, mid = false): string =>
  n <= 1 ? at(mid ? "st.secUnderMid" : "st.secUnder") : at(mid ? "st.secAboutMid" : "st.secAbout", { n: String(n < 10 ? n : Math.round(n)) });

/** "Under a second" / "About 2 seconds on this computer's graphics card, 5 seconds on the CPU alone". */
export function speedText(c: ModelCard): string {
  if (c.speedSeconds === undefined) return at("st.notMeasured");
  if (c.speedOnCpuSeconds === undefined) return secondsText(c.speedSeconds);
  return at("st.speedBoth", { gpu: secondsText(c.speedSeconds), cpu: secondsText(c.speedOnCpuSeconds, true) });
}

/** The sentence that goes next to every measured figure: what it rests on. */
export function sampleText(s: SpeechModelsView["sample"]): string {
  const part = (code: string) => at("st.samplePart", { n: String(s.recordings[code]), lang: languageName(code), words: String(s.words[code]) });
  return at("st.sample", { en: part("en"), de: part("de"), ar: part("ar"), machine: s.machine });
}

/** "English, German, Arabic and more". Automatic detection is not a language. */
export function languagesText(codes: readonly string[], shown = 3): string {
  const names = codes.filter((c) => c !== "auto").map(languageName);
  if (names.length <= shown) return names.length === 2 ? at("st.langsTwo", { a: names[0]!, b: names[1]! }) : names.join(at("st.listSep"));
  return at("st.langsMore", { list: names.slice(0, shown).join(at("st.listSep")) });
}

/** Memory is only shown when it was measured on this computer, with the setup it was measured in. */
export function memoryText(c: ModelCard): string {
  return c.memory ? at("st.memory", { mb: String(c.memory.mb), setup: c.memory.setup }) : at("st.notMeasured");
}

/** "Recommended for English" / "Recommended for German and Arabic"; empty when it is not the recommended model of any language. */
export function recommendedText(c: ModelCard): string {
  const list = recommendedList(c);
  return list ? at("st.recFor", { list }) : "";
}

/** "English", "German and Arabic", "English, German and 1 more": the languages without the lead word, for the compare table. */
function recommendedList(c: ModelCard): string {
  const names = c.recommendedFor.filter((l) => l !== "auto").map(languageName);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return at("st.recForTwo", { a: names[0]!, b: names[1]! });
  return at("st.recMore", { a: names[0]!, b: names[1]!, n: String(names.length - 2) });
}

/** "About 3 minutes left." / "Less than a minute left." / "" while there is no estimate. */
export function etaText(seconds: number | undefined): string {
  if (seconds === undefined) return "";
  if (seconds < 60) return at("st.etaLess");
  return at("st.eta", { m: Math.round(seconds / 60) });
}

/** "214 MB of 356 MB. About 3 minutes left." */
export function transferText(c: Pick<ModelCard, "transfer" | "bytes">): string {
  const t = c.transfer;
  if (!t) return "";
  if (t.state === "preparing") return at("st.preparing");
  const done = sizeText(t.fraction * c.bytes);
  if (t.state === "paused") return at("st.paused", { done, total: sizeText(c.bytes) });
  return [at("st.progress", { done, total: sizeText(c.bytes) }), etaText(t.etaSeconds)].filter(Boolean).join(" ");
}

/** The sentence under a failed download: what happened (it names the host) and that the part already there is kept. */
export function failureText(c: Pick<ModelCard, "failure">): string {
  const f = c.failure;
  if (!f) return "";
  const kept = f.keptBytes > 0 && f.kind !== "checksum" ? ` ${at("st.kept", { size: sizeText(f.keptBytes) })}` : "";
  return `${f.message}${kept}`;
}

const FAILURE_BUTTON_KEYS = { "try-again": "st.btnTry", "download-again": "st.btnAgain", "open-proxy-settings": "st.btnProxy", "free-space": "st.btnFolder" } as const;

/** The label of the fix button under a failed download; an advice this does not know is a plain retry. */
export const failureButton = (advice: string): string => at(FAILURE_BUTTON_KEYS[advice as keyof typeof FAILURE_BUTTON_KEYS] ?? "st.btnTry");

/** Title and body of the delete confirmation: how much disk it frees, and what stops when it was the last model. */
export function deleteConfirm(c: ModelCard, view: Pick<SpeechModelsView, "models">): { title: string; body: string } {
  const last = view.models.filter((m) => m.installed).length <= 1;
  const parts = [at("st.delFrees", { size: sizeText(Math.max(c.diskBytes, c.installed ? c.bytes : 0)) })];
  if (c.inUse && last) parts.push(at("st.delStops"));
  if (c.origin === "custom") parts.push(at("st.delCustom"));
  return { title: at("st.delTitle", { name: c.name }), body: parts.join(" ") };
}

/** Title and body of the confirmation for deleting the rewrite pass's writer. */
export function writerDeleteConfirm(w: Pick<WriterCard, "name" | "bytes" | "diskBytes">): { title: string; body: string } {
  return {
    title: at("st.delTitle", { name: w.name }),
    body: at("st.delWriter", { size: sizeText(Math.max(w.diskBytes, w.bytes)) }),
  };
}

/** The model in use first, then the ones recommended for a language, then the rest; the order of the list decides inside each group. */
export function sortedModels(models: readonly ModelCard[]): ModelCard[] {
  const recommended = (m: ModelCard) => Number(m.recommendedFor.length === 0);
  return models
    .map((m, i) => ({ m, i }))
    .sort((a, b) => Number(b.m.inUse) - Number(a.m.inUse) || recommended(a.m) - recommended(b.m) || a.i - b.i)
    .map((x) => x.m);
}

export function recommendationText(v: SpeechModelsView): { title: string; body: string; model: string } | undefined {
  const r = v.recommendation;
  if (!r) return undefined;
  const name = v.names[r.model] ?? r.model;
  const card = v.models.find((m) => m.id === r.model);
  const lang = languageName(r.language);
  const speed = card?.speedSeconds !== undefined ? ` ${at("st.recSpeed", { time: secondsText(card.speedSeconds) })}` : "";
  return { title: at("st.recTitle", { lang, name }), body: `${at("st.recBody", { lang })}${speed}`, model: r.model };
}

/** "After 15 minutes" for a number of minutes, "Never" for 0. */
export const idleLabel = (minutes: number): string => (minutes === 0 ? at("st.idleNever") : at("st.idleAfter", { n: minutes }));

/** What the device row says: what runs where, and why, in plain words. */
export function deviceLine(v: SpeechModelsView): string {
  const d = v.device;
  const where = { gpu: at("st.devGpu", { gpu: d.gpuName ?? at("st.devGpuName") }), cpu: at("st.devCpu") };
  const parts = [d.backend ? where[d.backend] : at("st.devNone")];
  if (d.movedToCpuByMemory) parts.push(at("st.devMoved"));
  return parts.join(" ");
}

function gpuText(d: SpeechModelsView["device"]): string {
  if (!d.gpuName) return at("st.hwNoGpu");
  return d.driver ? at("st.hwGpuDriver", { gpu: d.gpuName, driver: d.driver }) : d.gpuName;
}

export function hardwareLine(v: SpeechModelsView): string {
  const d = v.device;
  const bits = [gpuText(d), d.cores ? at("st.hwThreads", { n: String(d.cores) }) : "", d.memoryGb ? at("st.hwMemory", { n: String(d.memoryGb) }) : ""].filter(Boolean);
  return bits.join(". ");
}

function statusText(c: ModelCard): string {
  if (c.inUse) return at("st.statusUse");
  return at(c.installed ? "st.statusInstalled" : "st.statusNot");
}

export const MAX_COMPARED = 4;

/** What the compare picker starts with: the model in use, then the recommended ones, then the rest, up to the limit. */
export function defaultCompare(cards: readonly ModelCard[], max = MAX_COMPARED): string[] {
  const rank = (c: ModelCard) => {
    if (c.inUse) return 0;
    return c.recommendedFor.length > 0 ? 1 : 2;
  };
  return cards
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
    .slice(0, max)
    .map((x) => x.c.id);
}

/** Languages some model was measured in: the choices of the compare table's test language. */
export const compareLanguages = (cards: readonly ModelCard[]): string[] => [...new Set(cards.flatMap((c) => c.accuracy?.map((f) => f.language) ?? []))];

/** The picked ids after a click: a model leaves the list, or joins it while there is room. */
export function togglePicked(picked: readonly string[], id: string, max = MAX_COMPARED): string[] {
  if (picked.includes(id)) return picked.filter((x) => x !== id);
  return picked.length < max ? [...picked, id] : [...picked];
}

export interface CompareTable {
  names: string[];
  rows: { label: string; cells: string[] }[];
}

/** Side by side: the same facts as the cards, one column per model in the order given. Accuracy is for one test language, named in every cell. */
export function compareTable(cards: readonly ModelCard[], language = "en"): CompareTable {
  const row = (label: string, f: (c: ModelCard) => string) => ({ label, cells: cards.map(f) });
  return {
    names: cards.map((c) => c.name),
    rows: [
      row(at("st.rowAccuracy"), (c) => accuracyIn(c, language)),
      row(at("st.rowSpeed"), speedText),
      row(at("st.rowLanguages"), (c) => languagesText(c.languages, 6)),
      row(at("st.rowSize"), (c) => sizeText(c.bytes)),
      row(at("st.rowRecommended"), (c) => recommendedList(c) || at("st.notForLanguage")),
      row(at("st.rowLicence"), (c) => c.license.name),
      row(at("st.rowStatus"), (c) => statusText(c)),
    ],
  };
}
