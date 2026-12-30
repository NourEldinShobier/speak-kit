import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import type { UpdateState } from "../../../shared/updates";
import { appState } from "../../app-state.fixture";

vi.hoisted(() => {
  (globalThis as { window?: unknown }).window = { speakkit: {}, speakkitLibrary: {} };
});

import { updateLine } from "../settings/GeneralPage";
import { UpdateHero } from "./UpdateHero";

const hero = (update: UpdateState) => renderToStaticMarkup(<UpdateHero s={appState({ update })} />);

describe("UpdateHero", () => {
  it("shows checking as a quiet label with a busy bar", () => {
    const html = hero({ kind: "checking" });
    expect(html).toContain('data-update="checking"');
    expect(html).toContain("sk-about-hero__bar");
    expect(html).not.toContain("lm-pill"); // the line says it; a pill would say it twice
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
  it("after an update shows the installed note", () => {
    const html = renderToStaticMarkup(
      <UpdateHero s={appState({ update: { kind: "idle", checkedAtMs: 1 }, config: { ...appState().config, whatsNew: { version: appState().version, notes: ["x"] } } })} />,
    );
    expect(html).toContain("Installed on this computer");
  });
});

describe("the update line under the version on the General page", () => {
  const line = (update: UpdateState) => updateLine(appState({ update }), ((key: string, args?: object) => `${key} ${JSON.stringify(args ?? {})}`) as never);
  it("says what is happening while the update moves, and why this copy does not update", () => {
    expect(line({ kind: "checking" })).toContain("update.checking");
    expect(line({ kind: "downloading", version: "1.5.0", percent: 40 })).toBe('update.downloading {"version":"1.5.0","percent":40}');
    expect(line({ kind: "unsupported" })).toContain("update.unsupported");
  });
});
