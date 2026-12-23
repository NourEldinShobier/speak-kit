import { parseHTML } from "linkedom";
import { act, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { MeetingState } from "../../../shared/meetings/contract";

vi.mock("./MeetingPage", () => ({ MeetingPage: () => null }));
vi.mock("./MeetingRecordingPage", () => ({ MeetingRecordingPage: () => null }));
vi.mock("./MeetingsList", () => ({ MeetingsList: () => null }));
vi.mock("./RecordMeetingButton", () => ({ RecordDialogs: () => null }));
vi.mock("./useMeetingRows", () => ({ useMeetingRows: () => [], useMeetingSearch: () => [], useUnfinished: () => [] }));
const { MeetingsPage } = await import("./MeetingsPage");
const { RecordingToasts } = await import("./RecordingToasts");
const { createRoot } = await import("react-dom/client");

async function mount(node: ReactNode, api: object = {}) {
  const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  Object.assign(window, api);
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  for (const k of Object.getOwnPropertyNames(window)) if (/^[A-Z]/.test(k) && !(k in globalThis)) (globalThis as Record<string, unknown>)[k] = (window as unknown as Record<string, unknown>)[k];
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(node));
  return { window, document, render: (next: ReactNode) => act(async () => root.render(next)) };
}

afterEach(() => void vi.useRealTimers());

describe("an open meeting", () => {
  it("leaves Alt+Left to the app's history", async () => {
    const go = vi.fn();
    const m = await mount(<MeetingsPage view="m1" go={go} swap={vi.fn()} onDownloadModel={vi.fn()} />);
    const press = Object.assign(new m.window.Event("keydown"), { altKey: true, key: "ArrowLeft" });
    await act(async () => void m.window.dispatchEvent(press));
    expect(go).not.toHaveBeenCalled();
  });
});

describe("the toasts after a recording", () => {
  it("lets the ready toast leave when it follows a warning", async () => {
    vi.useFakeTimers();
    const row = { id: "meeting-m1", status: "done", title: "Plan", durationSec: 60 };
    let push = () => {};
    const rows: (typeof row)[] = [];
    const api = { speakkitTranscripts: { list: async () => rows, onPush: (f: () => void) => ((push = f), () => {}) } };
    const state = { state: "idle", saved: { meeting: { id: "m1" }, endedBy: "cap" } } as unknown as MeetingState;
    const m = await mount(<RecordingToasts state={state} onOpenMeeting={() => {}} />, api);
    rows.push(row);
    await act(async () => push());
    const close = m.document.querySelector(".lm-toast-slot button") as HTMLButtonElement;
    await act(async () => void close.click());
    expect(m.document.querySelectorAll(".lm-toast-slot")).toHaveLength(1);
    await act(async () => void vi.advanceTimersByTime(9000));
    expect(m.document.querySelectorAll(".lm-toast-slot")).toHaveLength(0);
  });
});
