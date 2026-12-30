import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { STORE_EXTENSION_ID, acceptedExtensionIds, entryFor, offerStoreExtension, removeStoreExtension, storeInstallEnabled, type Registry } from "./extension-store";

let home: string;
beforeEach(async () => void (home = await mkdtemp(path.join(os.tmpdir(), "sk-store-"))));
afterEach(() => rm(home, { recursive: true, force: true }));
const fakeRegistry = () => {
  const entries = new Map<string, string>();
  const r: Registry = { set: async (k, _n, v) => void entries.set(k, v), remove: async (k) => void entries.delete(k) };
  return { entries, r };
};
const ID = "abcdefghijklmnopabcdefghijklmnop";
const base = (o: object = {}) => ({ platform: "win32", home, id: ID, consent: true, removedByUser: new Set<string>(), ...o });

describe("store install", () => {
  it("is off by default: no id, nothing written", async () => {
    expect(STORE_EXTENSION_ID).toBe("");
    expect(storeInstallEnabled()).toBe(false);
    const f = fakeRegistry();
    expect(await offerStoreExtension("chrome", { ...base({ id: "" }), registry: f.r })).toEqual({ ok: false, reason: "off" });
    expect(f.entries.size).toBe(0);
  });
  it("writes the per-user entry on Windows for two browsers, then removes one", async () => {
    const f = fakeRegistry();
    for (const b of ["chrome", "edge"]) expect(await offerStoreExtension(b, { ...base(), registry: f.r })).toEqual({ ok: true });
    expect([...f.entries.keys()].every((k) => k.startsWith("HKCU\\"))).toBe(true);
    expect(f.entries.size).toBe(2);
    await removeStoreExtension("chrome", { platform: "win32", home, id: ID, registry: f.r });
    expect(f.entries.size).toBe(1);
  });
  it("writes the JSON file on macOS and removes it", async () => {
    const f = fakeRegistry();
    expect(await offerStoreExtension("chrome", { ...base({ platform: "darwin" }), registry: f.r })).toEqual({ ok: true });
    const e = entryFor("chrome", ID, { platform: "darwin", home });
    if (e?.kind !== "json") throw new Error("json entry expected");
    expect(JSON.parse(await readFile(e.file, "utf8"))).toEqual({ external_update_url: "https://clients2.google.com/service/update2/crx" });
    await removeStoreExtension("chrome", { platform: "darwin", home, id: ID, registry: f.r });
    await expect(access(e.file)).rejects.toBeTruthy();
  });
  it("needs consent, respects a user who removed it, skips unverified browsers", async () => {
    const f = fakeRegistry();
    expect(await offerStoreExtension("chrome", { ...base({ consent: false }), registry: f.r })).toMatchObject({ reason: "no-consent" });
    expect(await offerStoreExtension("chrome", { ...base({ removedByUser: new Set(["chrome"]) }), registry: f.r })).toMatchObject({ reason: "removed-by-user" });
    expect(await offerStoreExtension("brave", { ...base(), registry: f.r })).toMatchObject({ reason: "unsupported" });
    expect(f.entries.size).toBe(0);
  });
  it("reports a denied write as a typed error", async () => {
    const r: Registry = { set: () => Promise.reject(Object.assign(new Error("x"), { code: "EACCES" })), remove: async () => undefined };
    expect(await offerStoreExtension("chrome", { ...base(), registry: r })).toEqual({ ok: false, reason: "write-failed", code: "EACCES" });
  });
  it("pairing accepts both ids once a store id is set", () => {
    expect(acceptedExtensionIds("")).toHaveLength(1);
    expect(acceptedExtensionIds(ID)).toHaveLength(2);
  });
});
