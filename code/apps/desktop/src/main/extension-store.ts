import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Offers the Chrome Web Store build of the extension to browsers that read Chromium's external-extension locations. OFF while this is
 * empty: nothing in the app calls into the module, and there is no setting or screen for it. Set it to the store id once a listing exists.
 */
export const STORE_EXTENSION_ID = "";
/** Pairing accepts both builds: the unpacked one has the id its manifest `key` gives, the store one gets the store's. The server's default accepts any extension that holds the pairing token; pass this list if that is ever narrowed. */
export const UNPACKED_EXTENSION_ID = "SET-FROM-MANIFEST-KEY";
export const acceptedExtensionIds = (store = STORE_EXTENSION_ID): string[] => (store ? [UNPACKED_EXTENSION_ID, store] : [UNPACKED_EXTENSION_ID]);
export const storeInstallEnabled = (store = STORE_EXTENSION_ID): boolean => store !== "";

/** The update service each browser's own store answers to (documented for Chrome and Edge). */
const UPDATE_URL = { chrome: "https://clients2.google.com/service/update2/crx", edge: "https://edge.microsoft.com/extensionwebstorebase/v1/crx" } as const;
type Supported = keyof typeof UPDATE_URL;

/** Where a browser reads its per-user external-extension entry. Chrome documents the machine-wide registry key and macOS folder; the per-user (HKCU) key is inferred. Edge on macOS and every other Chromium browser are unverified and not offered. */
export type Entry = { kind: "registry"; key: string; value: string } | { kind: "json"; file: string };
export function entryFor(browser: string, id: string, o: { platform: string; home: string }): Entry | null {
  if (!(browser in UPDATE_URL)) return null;
  const b = browser as Supported;
  if (o.platform === "win32") return { kind: "registry", key: `HKCU\\Software\\${b === "chrome" ? "Google\\Chrome" : "Microsoft\\Edge"}\\Extensions\\${id}`, value: UPDATE_URL[b] };
  if (o.platform === "darwin" && b === "chrome") return { kind: "json", file: path.join(o.home, "Library", "Application Support", "Google", "Chrome", "External Extensions", `${id}.json`) };
  return null;
}

/** The Windows registry, behind an interface so tests never touch the real one. */
export interface Registry {
  set(key: string, name: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}
export type StoreResult = { ok: true } | { ok: false; reason: "off" | "no-consent" | "removed-by-user" | "unsupported" | "write-failed"; code?: string };

interface Where {
  platform: string;
  home: string;
  registry: Registry;
  id?: string;
}
interface Offer extends Where {
  /** The user ticked the box in setup. */
  consent: boolean;
  /** Browsers the user removed the store extension from: their entries stay off. */
  removedByUser: ReadonlySet<string>;
}
const codeOf = (e: unknown) => (e as NodeJS.ErrnoException).code ?? "unknown";

/** Writes the entry for one browser, for this user only. The browser picks it up at its next start and asks the user to enable it. */
export async function offerStoreExtension(browser: string, d: Offer): Promise<StoreResult> {
  const id = d.id ?? STORE_EXTENSION_ID;
  if (!storeInstallEnabled(id)) return { ok: false, reason: "off" };
  if (!d.consent) return { ok: false, reason: "no-consent" };
  if (d.removedByUser.has(browser)) return { ok: false, reason: "removed-by-user" };
  const e = entryFor(browser, id, d);
  if (!e) return { ok: false, reason: "unsupported" };
  try {
    if (e.kind === "registry") await d.registry.set(e.key, "update_url", e.value);
    else {
      await mkdir(path.dirname(e.file), { recursive: true });
      await writeFile(e.file, JSON.stringify({ external_update_url: UPDATE_URL.chrome }));
    }
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, reason: "write-failed", code: codeOf(err) };
  }
}

/** Removes the entry (uninstall, or the user withdrew consent). An entry that is already gone is fine. */
export async function removeStoreExtension(browser: string, d: Where): Promise<StoreResult> {
  const id = d.id ?? STORE_EXTENSION_ID;
  if (!storeInstallEnabled(id)) return { ok: false, reason: "off" };
  const e = entryFor(browser, id, d);
  if (!e) return { ok: false, reason: "unsupported" };
  try {
    if (e.kind === "registry") await d.registry.remove(e.key);
    else await rm(e.file, { force: true });
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, reason: "write-failed", code: codeOf(err) };
  }
}
