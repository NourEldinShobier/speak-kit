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
vi.mock("../tidying", () => ({ TidyingRow: () => null }));
vi.mock("../engines", () => ({ useSpeechModels: () => ({ view: undefined }), SpeechModelsSection: () => null }));

import { DictationPage } from "./DictationPage";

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
  it("opens with the ready status, the try-it field and the four rows", () => {
    const html = page(status());
    for (const part of ["Ready. Hold", "Try it: click here", "Shortcut", "Microphone", "Language", "Writing style", "As spoken", "More options"]) expect(html).toContain(part);
    expect(html).not.toContain("Words today");
  });

  it("says Dictation is off, with no try-it field", () => {
    const t = text(page(status({ settings: { ...status().settings, enabled: false } })));
    expect(t).toContain("Dictation is off. Turn it on to talk.");
    expect(t).not.toContain("Try it:");
  });

  it("says when there is no microphone and when speech is downloading", () => {
    expect(text(page(status({ mic: { kind: "none" } as DictationStatus["mic"] })))).toContain("No microphone found");
    const loading = status({ modelInstalled: false, models: [{ ...turbo, installed: false, progress: { kind: "downloading", fraction: 0.4 } as never }] });
    expect(text(page(loading))).toContain("Downloading speech 40%");
  });

  it("keeps the rest under More options, closed at first", () => {
    const t = text(page(status()));
    expect(t).not.toContain("View history");
    expect(t).not.toContain("Only while I hold the key");
  });

  it("says when the hotkey could not start, and stays quiet otherwise", () => {
    expect(text(page(status({ hotkeyFailed: true })))).toContain("The hotkey could not start");
    expect(text(page(status()))).not.toContain("The hotkey could not start");
  });
});
