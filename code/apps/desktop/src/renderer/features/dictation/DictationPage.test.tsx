import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { DictationStatus, ModelView } from "../../../shared/dictation/contract";
import { DEFAULT_DICTATION } from "../../../shared/dictation/settings";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitDictation: {} };
});

const current = vi.hoisted(() => ({ status: null as unknown }));
vi.mock("./useDictation", () => ({ useDictation: () => current.status }));
const perms = vi.hoisted(() => ({ status: null as unknown }));
vi.mock("./usePermissions", () => ({ usePermissions: () => perms.status }));
vi.mock("../engines", () => ({ useSpeechModels: () => ({ view: undefined }), SpeechModelsSection: () => null }));

import { DictationPage, todayStats } from "./DictationPage";
import { HistoryRow } from "../history/HistoryRow";

const turbo: ModelView = {
  id: "large-v3-turbo-q5_0",
  name: "Whisper Large v3 Turbo",
  tag: "Accurate",
  description: "Best accuracy.",
  bytes: 574_041_195,
  installed: true,
  selected: true,
  languages: ["auto", "en", "de", "ar"],
};
const parakeet: ModelView = {
  id: "parakeet-tdt-0.6b-v3-q4_0",
  name: "Parakeet v3",
  tag: "Fast",
  description: "Very fast.",
  bytes: 355_615_679,
  installed: false,
  selected: false,
  languages: ["auto", "en", "de"],
};

const status = (over: Partial<DictationStatus> = {}): DictationStatus => ({
  supported: true,
  enabled: true,
  hotkeyReady: true,
  phase: "idle",
  settings: { ...DEFAULT_DICTATION, enabled: true, hotkey: "ControlLeft+AltLeft+Space", language: "en" },
  models: [turbo, parakeet],
  modelInstalled: true,
  modelReady: true,
  historyCount: 128,
  paused: false,
  platform: "win32",
  readerShortcuts: {},
  mic: { kind: "ready", label: "Microphone Array" },
  devices: [],
  historyStatus: "ok",
  historyRev: 0,
  keptRecordings: 0,
  rewriteKey: false,
  ...over,
});
const page = (s: DictationStatus | null, open = () => undefined) => ((current.status = s), renderToStaticMarkup(<DictationPage openHistory={open} />));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => void ((current.status = null), (perms.status = null)));

describe("the Dictation page", () => {
  it("opens with the status card, today's three numbers and the try-it field", () => {
    const t = text(page(status()));
    expect(t).toContain("Dictation is on");
    expect(t).toContain("Hold the shortcut in any app and speak. Release to paste.");
    for (const label of ["Words today", "Speaking speed", "Time saved", "Try it"]) expect(t).toContain(label);
  });

  it("says Dictation is off, with no numbers", () => {
    const t = text(page(status({ settings: { ...status().settings, enabled: false } })));
    expect(t).toContain("Dictation is off");
    expect(t).not.toContain("Words today");
  });

  it("shows the shortcut with All shortcuts, and no tabs and no Models tab", () => {
    const html = page(status());
    expect(text(html)).toContain("All shortcuts");
    expect(html).not.toContain('role="radio">Models');
    expect(text(html)).not.toContain("Models");
  });

  it("offers Fast and Accurate with the one in use marked, and keeps the rest under More options", () => {
    const html = page(status());
    expect(html).toContain('data-testid="speech-quality"');
    expect(text(page(status({ models: [{ ...turbo, selected: false }, { ...parakeet, installed: true, selected: true }] })))).toContain("Speech quality");
    expect(text(html)).toContain("More options");
  });

  it("says when the hotkey could not start, and stays quiet otherwise", () => {
    expect(text(page(status({ hotkeyFailed: true })))).toContain("The hotkey could not start");
    expect(text(page(status()))).not.toContain("The hotkey could not start");
  });

  it("draws the level meter only while dictation is on, when the microphone may be open", () => {
    expect(page(status())).toContain('role="meter"');
    expect(page(status({ settings: { ...status().settings, enabled: false } }))).not.toContain('role="meter"');
  });

  it("keeps the Fast and Accurate cards closed once a model is installed, with both sizes in one line", () => {
    expect(page(status())).not.toContain('data-testid="model-fast"');
    expect(text(page(status()))).toContain("Fast 356 MB, Accurate 574 MB.");
    expect(page(status({ models: [{ ...turbo, installed: false, selected: false }, parakeet] }))).toContain('data-testid="model-fast"');
  });

  it("keeps the history link inside More options, closed at first", () => {
    expect(text(page(status()))).toContain("More options");
    expect(text(page(status()))).not.toContain("View history");
  });
});

describe("today's numbers", () => {
  const now = new Date(2026, 11, 20, 12).getTime();
  const item = (at: number, text: string, durationMs: number) => ({ id: String(at), at, text, raw: text, durationMs, expiresInMs: null });
  it("counts words, speed and time saved for today only", () => {
    const n = todayStats([item(now - 1000, "one two three four", 6000), item(now - 3 * 86_400_000, "old words here", 1000)], now);
    expect(n).toMatchObject({ count: 1, words: 4, wpm: 40 });
  });
  it("gives no speed or time saved for an entry with no duration", () => {
    expect(todayStats([item(now - 1000, "one two three", 0)], now)).toMatchObject({ count: 1, words: 3, wpm: 0 });
  });
  it("is all zero when nothing was dictated today", () => {
    expect(todayStats([], now)).toMatchObject({ count: 0, words: 0, wpm: 0, savedMin: 0 });
  });
});

describe("history rows", () => {
  const entry = { id: "a", at: Date.now(), text: "Sounds good, I will send the draft.", raw: "x", durationMs: 2000, expiresInMs: null, appName: "Slack" };
  const row = (over = {}, props = {}) => text(renderToStaticMarkup(<HistoryRow item={{ ...entry, ...over }} copied={false} onCopy={() => undefined} onFix={() => undefined} onDelete={() => undefined} {...props} />));
  it("has Copy and Fix, and Paste again only when given", () => {
    expect(row()).toContain("Copy");
    expect(row()).toContain("Fix");
    expect(row()).not.toContain("Paste again");
    expect(row({}, { onPaste: () => undefined })).toContain("Paste again");
  });
  it("marks the copy button for arrow keys and names it from the translation", () => {
    expect(renderToStaticMarkup(<HistoryRow item={entry} copied={false} onCopy={() => undefined} onFix={() => undefined} onDelete={() => undefined} />)).toContain("data-hist-copy");
  });
  it("marks a recovered entry", () => {
    expect(row({ kind: "restored" })).toContain("Recovered");
    expect(row()).not.toContain("Recovered");
  });
});
