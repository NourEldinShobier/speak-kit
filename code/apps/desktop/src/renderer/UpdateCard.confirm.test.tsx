import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { appState } from "./app-state.fixture";

const dictation = vi.hoisted(() => ({ phase: "idle" }));
vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});
// The confirm step opens on a click; static markup cannot click, so start it open.
vi.mock("react", async (orig) => {
  const react = await orig<typeof import("react")>();
  return { ...react, useState: (init: unknown) => react.useState(init === false ? true : init) };
});
vi.mock("./features/dictation-bridge", () => ({ useDictation: () => dictation }));

import { UpdateCard } from "./UpdateCard";

const reading = { ...appState().reader, status: "playing" as const };
const card = (onQuit: boolean, over = {}) => renderToStaticMarkup(<UpdateCard s={appState({ update: { kind: "ready", version: "0.3.2", onQuit }, ...over })} />);

describe("UpdateCard restart confirmation", () => {
  it("names the work a restart stops", () => {
    dictation.phase = "idle";
    const html = card(false, { reader: reading });
    for (const text of ['data-testid="update-confirm"', "Keep working", "Restart anyway"]) expect(html).toContain(text);
  });

  it("is skipped when nothing is running or the install waits for quit", () => {
    dictation.phase = "idle";
    expect(card(false)).toContain('data-testid="update-ready"');
    expect(card(true, { reader: reading })).toContain('data-testid="update-ready"');
  });
});
