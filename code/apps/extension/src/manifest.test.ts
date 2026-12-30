import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

describe("manifest", () => {
  it("asks for the loopback address only; the extension contacts 127.0.0.1", () => {
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
    expect(manifest.host_permissions).toEqual(["http://127.0.0.1/*"]);
  });

  it("asks for the tabs permission only when the user turns on site-aware dictation, so the install shows no history warning", () => {
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
    expect(manifest.permissions).toContain("alarms");
    expect(manifest.permissions).not.toContain("tabs");
    expect(manifest.optional_permissions).toEqual(["tabs"]);
    expect(manifest.host_permissions).toEqual(["http://127.0.0.1/*"]);
  });

  it("does not ask to read the clipboard; the user pastes into the page's own fields", () => {
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
    expect(manifest.permissions).not.toContain("clipboardRead");
  });

  it("keeps the pairing file out of web_accessible_resources: web pages must not read it", () => {
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
    const listed = (manifest.web_accessible_resources ?? []).flatMap((w: { resources: string[] }) => w.resources);
    expect(listed.filter((r: string) => /pairing|\*/.test(r))).toEqual([]);
  });

  it("pins the extension id with a public key", () => {
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
    expect(manifest.key).toMatch(/^MII[A-Za-z0-9+/]+=*$/);
  });
});
