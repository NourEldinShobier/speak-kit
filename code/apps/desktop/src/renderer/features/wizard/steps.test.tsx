import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const st = vi.hoisted(() => ({
  card: undefined as Record<string, unknown> | undefined,
  failed: false,
  mic: "granted",
  modelInstalled: false,
  phase: "idle",
}));
vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {}, addEventListener: () => {}, removeEventListener: () => {} };
});
vi.mock("./mic", () => ({ useMic: () => st.mic, useMicLevel: () => ({ levels: [0], silent: false, recheck: () => {} }) }));
vi.mock("../dictation", async () => ({
  ...(await vi.importActual<object>("../dictation/MacNotices")),
  ...(await vi.importActual<object>("../dictation/permissions-model")),
  ...(await vi.importActual<object>("../dictation/usePermissions")),
  // The Dictation page's card has its own tests; the mocked status here is only what the step reads.
  StatusCard: () => null,
  dictation: { setEnabled: vi.fn() },
  useDictation: () => ({ settings: { language: "keyboard", hotkey: "Ctrl+Space" }, phase: st.phase, hotkeyReady: true, hotkeyFailed: false, modelInstalled: st.modelInstalled }),
}));
vi.mock("../engines", () => ({
  models: { download: vi.fn(), pauseDownload: vi.fn(), openModelsFolder: vi.fn() },
  useSpeechModels: () => ({ view: st.card ? { models: [st.card] } : undefined, failed: st.failed }),
}));
vi.mock("../extension", () => ({ InstallExtension: () => <div>install</div>, ExtensionStatus: () => null }));
vi.mock("../../change", () => ({ change: vi.fn() }));
vi.mock("./dictation-step", () => ({ languageChoice: () => undefined, practiceStage: () => "idle", seenPress: (p: boolean) => p }));

vi.stubGlobal("navigator", { onLine: true });
import { BrowserStep } from "./BrowserStep";
import { ResumeStep } from "./ResumeStep";
import { SpeechModelStep } from "./SpeechModelStep";

const base = { id: "m", bytes: 150_000_000, installed: false, inUse: true };
const model = () => renderToStaticMarkup(<SpeechModelStep onBack={() => {}} onNext={() => {}} />);
const browser = (lastSeenMs: number | null) => renderToStaticMarkup(<BrowserStep s={{ pairing: { lastSeenMs } } as never} onBack={() => {}} />);

beforeEach(() => {
  Object.assign(st, { card: { ...base }, failed: false, mic: "granted", modelInstalled: false, phase: "idle" });
});

describe("SpeechModelStep", () => {
  it("shows download progress with a Pause button", () => {
    st.card = { ...base, transfer: { state: "running", fraction: 0.4 } };
    const h = model();
    expect(h).toContain('aria-valuenow="40"');
    expect(h).toContain("Pause");
  });

  it("shows the cause and Try again when the download failed", () => {
    st.card = { ...base, failure: { kind: "unreachable", message: "host unreachable", host: "h", keptBytes: 0, advice: "" } };
    const h = model();
    expect(h).toContain("host unreachable");
    expect(h).toContain("Try again");
  });

  it("keeps the stopped percentage and ends the cause with a full stop", () => {
    st.card = { ...base, failure: { kind: "unreachable", message: "host unreachable", host: "h", keptBytes: 57_000_000, advice: "" } };
    const h = model();
    expect(h).toContain('aria-valuenow="38"');
    expect(h).toContain("host unreachable. What is downloaded");
  });

  it("shows the installed row", () => {
    st.card = { ...base, installed: true };
    expect(model()).toContain("sk-tile--green");
  });

  it("offers the models folder when it cannot be read", () => {
    st.card = { ...base, failure: { kind: "disk", message: "x", host: "h", keptBytes: 0, advice: "" } };
    const h = model();
    expect(h).toContain("Choose folder");
    expect(h).not.toContain('data-testid="model-card"');
  });
});

describe("BrowserStep", () => {
  it("shows the install steps and Skip while not connected", () => {
    const h = browser(null);
    expect(h).toContain("Skip");
    expect(h).not.toContain("sk-chip-tag--green");
  });

  it("shows the connected chip and Finish once the extension has called", () => {
    const h = browser(Date.now());
    expect(h).toContain("sk-chip-tag--green");
    expect(h).toContain("Finish");
  });
});

describe("ResumeStep", () => {
  it("checks the rows that are finished and counts them", () => {
    st.modelInstalled = true;
    const h = renderToStaticMarkup(<ResumeStep s={{ pairing: { lastSeenMs: null } } as never} at={1} onBack={() => {}} onContinue={() => {}} onTry={() => {}} />);
    expect(h.match(/sk-tile--green/g)).toHaveLength(2);
    expect(h).toContain("sk-tile--grey");
  });
});
