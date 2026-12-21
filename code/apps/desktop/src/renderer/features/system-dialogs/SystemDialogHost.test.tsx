import { parseHTML } from "linkedom";
import { act, type ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import type { AppState, UiEvent } from "../../../shared/ipc";
import { appState } from "../../app-state.fixture";

const h = vi.hoisted(() => ({
  listener: null as null | ((e: unknown) => void),
  calls: [] as string[],
}));
vi.mock("../../ui", () => ({
  api: {
    onUi: (cb: (e: unknown) => void) => ((h.listener = cb), () => (h.listener = null)),
    repairModel: async (id: string) => void h.calls.push(`repair:${id}`),
    cancelRepair: async (id: string) => void h.calls.push(`cancel:${id}`),
    chooseModelsFolder: async () => void h.calls.push("folder"),
    openSystemSettings: async (k: string) => void h.calls.push(`settings:${k}`),
    updateAction: async (a: string) => void h.calls.push(`update:${a}`),
  },
}));
vi.mock("../../i18n", async (original) => {
  const m = await original<typeof import("../../i18n")>();
  return { ...m, useT: () => m.ENGLISH };
});
// The dialog itself needs a browser's layout: this stands in for it with the same props.
vi.mock("@speakkit/ui", async (original) => ({
  ...(await original<typeof import("@speakkit/ui")>()),
  Modal: ({ open, title, children, footer }: { open: boolean; title: string; children: ReactNode; footer: ReactNode }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
        {footer}
      </div>
    ) : null,
}));
const { SystemDialogHost } = await import("./SystemDialogHost");
const { createRoot } = await import("react-dom/client");

async function mount(state = appState()) {
  const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  for (const k of Object.getOwnPropertyNames(window)) if (/^[A-Z]/.test(k) && !(k in globalThis)) (globalThis as Record<string, unknown>)[k] = (window as unknown as Record<string, unknown>)[k];
  h.calls.length = 0;
  const nav: string[] = [];
  await act(async () => createRoot(document.getElementById("root")!).render(<SystemDialogHost s={state} onOpenVoices={() => nav.push("voices")} onOpenStorage={() => nav.push("storage")} />));
  return { document, nav };
}
const send = (dialog: Extract<UiEvent, { type: "system-dialog" }>["dialog"]) => act(async () => h.listener?.({ type: "system-dialog", dialog }));
const press = async (d: Document, text: string) => act(async () => ([...d.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLElement).click());
const disk = { kind: "disk-full", modelId: "kokoro", model: "Kokoro", needBytes: 2.4e9, freeBytes: 1.1e9, drive: "E:\\" } as const;

describe("SystemDialogHost", () => {
  it("shows nothing until main sends an event", async () => {
    const { document } = await mount();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("K3: Manage storage opens Settings storage and closes; Choose another folder asks main", async () => {
    const { document, nav } = await mount();
    await send(disk);
    expect(document.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toBe("Not enough disk space");
    await press(document, "Manage storage");
    expect(nav).toEqual(["storage"]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await send(disk);
    await press(document, "Choose another folder");
    expect(h.calls).toEqual(["folder"]);
  });

  it("K4: Repair runs the repair of that model; Open Voices navigates", async () => {
    const { document, nav } = await mount();
    await send({ kind: "model-checksum", modelId: "kokoro", model: "Kokoro", expected: "3f9a", got: "77b0" });
    await press(document, "Repair");
    expect(h.calls).toEqual(["repair:kokoro"]);
    await press(document, "Open Voices");
    expect(nav).toEqual(["voices"]);
  });

  it("K6: Open Windows settings opens the microphone page; Upload a file opens Voices", async () => {
    const { document, nav } = await mount();
    await send({ kind: "mic-blocked" });
    await press(document, "Open Windows settings");
    expect(h.calls).toEqual(["settings:microphone"]);
    await send({ kind: "mic-blocked" });
    await press(document, "Upload a file");
    expect(nav).toEqual(["voices"]);
  });

  it("K10: progress events update the dialog and Cancel cancels that repair", async () => {
    const { document } = await mount();
    const p = (doneBytes: number) => ({ kind: "model-repair-progress", modelId: "kokoro", model: "Kokoro", doneBytes, totalBytes: 330e6, secondsLeft: 20, state: "running" }) as const;
    await send(p(100e6));
    const first = document.body.textContent;
    await send(p(205e6));
    expect(document.body.textContent).not.toBe(first);
    await press(document, "Cancel");
    expect(h.calls).toEqual(["cancel:kokoro"]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("K10: Run in background keeps the modal closed on later progress, and a new repair reopens it", async () => {
    const { document } = await mount();
    const p = (doneBytes: number, state: "running" | "done" | "failed" = "running", secondsLeft: number | null = 20) =>
      ({ kind: "model-repair-progress", modelId: "kokoro", model: "Kokoro", doneBytes, totalBytes: 330e6, secondsLeft, state }) as const;
    await send(p(100e6));
    await press(document, "Run in background");
    await send(p(150e6));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await send(p(330e6, "done"));
    await send(p(0, "running", null));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("K10: a done event closes the repair modal and lets the update checksum dialog show", async () => {
    const update = { kind: "error", phase: "download", error: { code: "update-checksum" } } as unknown as AppState["update"];
    const { document } = await mount(appState({ update }));
    expect(document.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toBe("An update file failed its check");
    await send({ kind: "model-repair-progress", modelId: "kokoro", model: "Kokoro", doneBytes: 1, totalBytes: 2, secondsLeft: 1, state: "running" });
    await send({ kind: "model-repair-progress", modelId: "kokoro", model: "Kokoro", doneBytes: 2, totalBytes: 2, secondsLeft: null, state: "done" });
    expect(document.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toBe("An update file failed its check");
    expect([...document.querySelectorAll("button")].some((b) => b.textContent === "Open Voices")).toBe(false);
  });
});
