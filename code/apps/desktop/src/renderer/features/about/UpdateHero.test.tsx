import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { UpdateState } from "../../../shared/updates";
import { appState } from "../../app-state.fixture";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});

import { UpdateHero } from "./UpdateHero";

const hero = (update: UpdateState) => renderToStaticMarkup(<UpdateHero s={appState({ update })} />);

describe("UpdateHero", () => {
  it("shows checking as a quiet label with a busy bar", () => {
    const html = hero({ kind: "checking" });
    expect(html).toContain('data-update="checking"');
    expect(html).toContain("sk-about-hero__bar");
  });
  it("shows the version being downloaded with its progress", () => {
    const html = hero({ kind: "downloading", version: "1.5.0", percent: 40 });
    expect(html).toContain("1.5.0");
    expect(html).toContain("40");
  });
  it("has no pill when idle", () => {
    expect(hero({ kind: "idle", checkedAtMs: null })).not.toContain("lm-pill");
  });
  it("shows a short failed pill with the reason in the line", () => {
    const html = hero({ kind: "error", error: { code: "unexpected", args: { detail: "x" } }, phase: "download" });
    expect(html).toContain("lm-pill--red");
    expect(html).toContain("Update failed");
  });
  it("shows ready in green and available in blue", () => {
    expect(hero({ kind: "ready", version: "1.5.0" } as UpdateState)).toContain("lm-pill--green");
    expect(hero({ kind: "available", version: "1.5.0" } as UpdateState)).toContain("lm-pill--blue");
  });
  it("labels the restarting bar as installing, not checking", () => {
    const html = hero({ kind: "restarting", version: "1.5.0" } as UpdateState);
    expect(html).toContain("Installing the update");
  });
  it("says updates are off for a portable copy, in the hero and a banner", () => {
    const html = hero({ kind: "unsupported" });
    expect(html).toContain("Version 0.2.0, portable copy.");
    expect(html).toContain("Updates are off for this build");
  });
  it("after an update shows the installed note and a What's new link", () => {
    const html = renderToStaticMarkup(<UpdateHero s={appState({ update: { kind: "idle", checkedAtMs: 1 }, config: { ...appState().config, whatsNew: { version: appState().version, notes: ["x"] } } })} />);
    expect(html).toContain("What&#x27;s new");
    expect(html).toContain("Installed on this computer");
  });
  it("has no What's new link before an update was installed", () => {
    expect(hero({ kind: "idle", checkedAtMs: 1 })).not.toContain("about-whats-new");
  });
});
