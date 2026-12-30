import { describe, expect, it, vi } from "vite-plus/test";
import type { DictationService } from "./service";

let handler: (method: string) => (...a: unknown[]) => Promise<unknown>;

vi.mock("electron", () => ({ ipcMain: { on: () => undefined }, shell: {} }));
vi.mock("../ipc-register", () => ({ registerValidatedIpc: (_: unknown, o: { handler: typeof handler }) => void (handler = o.handler) }));
const { registerDictationIpc } = await import("./ipc");

function rig(saved: boolean) {
  const patches: unknown[] = [];
  const d = {
    speechWriter: "openai",
    rewriteWriter: "local",
    providers: { canEncrypt: () => true, hasKey: async () => saved, removeKey: async () => undefined, list: async () => ({}) },
    resumeOnlineSpeech: () => undefined,
    patchSettings: async (p: unknown) => void patches.push(p),
  };
  registerDictationIpc(d as unknown as DictationService, () => true);
  return patches;
}

describe("online speech over IPC", () => {
  it("refuses the service without a saved key", async () => {
    const patches = rig(false);
    expect(await handler("speechSetWriter")("openai")).toEqual({ ok: false, code: "no-key" });
    expect(patches).toEqual([]);
  });

  it("returns speech to this computer when the key is removed", async () => {
    const patches = rig(true);
    await handler("rewriteRemoveKey")("openai");
    expect(patches).toEqual([{ speechWriter: "local" }]);
  });
});
