import { describe, expect, it, vi } from "vite-plus/test";
import type { Ctx } from "./context";
import { meetingAnnouncer } from "./desktop-toasts";
import type { ToastCenter } from "./toasts";

vi.mock("electron", () => ({ Notification: { isSupported: () => false } }));
vi.mock("./icon", () => ({ appIcon: () => undefined }));

describe("meeting notices", () => {
  it("each leads to its meeting: the finished one by its library id, the running one to the recording page", () => {
    const sendUi = vi.fn();
    const notify = vi.fn<(t: { title: string; body: string; onClick: () => void }) => void>();
    const say = meetingAnnouncer({ showWindow: vi.fn(), sendUi } as unknown as Ctx, { notify } as unknown as ToastCenter);
    say.ready({ id: "meeting-1", title: "Supplier call", durationSec: 1560 });
    say.stillRecording("2");
    say.silent("others", "2");
    expect(notify.mock.calls[0]![0]).toMatchObject({ title: "Meeting text is ready", body: "Supplier call, 26 minutes" });
    for (const [t] of notify.mock.calls) t.onClick();
    expect(sendUi.mock.calls.map(([e]) => e as unknown)).toEqual([
      { type: "open-meeting", id: "meeting-1" },
      { type: "open-meeting", id: "2", recording: true },
      { type: "open-meeting", id: "2", recording: true },
    ]);
  });
});
