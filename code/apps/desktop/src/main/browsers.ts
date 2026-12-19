import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { launchEnv } from "./system/launch-env";

/** An installed Chromium-based browser. `exe` is the program on Windows and the .app folder on macOS. */
export interface Browser {
  id: string;
  name: string;
  exe: string;
  /** The URL scheme of its own pages: chrome, edge, brave... */
  scheme: string;
}

interface Kind {
  id: string;
  name: string;
  /** Program name on Windows, compared in lower case. */
  win: string;
  /** Folder name in /Applications on macOS. */
  mac: string;
  scheme: string;
  /** Start of the Windows ProgId the browser registers for web links. */
  prog: string;
}

/** The browsers that can load an unpacked extension. Helium is a Chromium build and keeps the chrome:// pages. */
export const KINDS: readonly Kind[] = [
  { id: "chrome", name: "Google Chrome", win: "chrome.exe", mac: "Google Chrome", scheme: "chrome", prog: "chromehtml" },
  { id: "edge", name: "Microsoft Edge", win: "msedge.exe", mac: "Microsoft Edge", scheme: "edge", prog: "msedgehtm" },
  { id: "brave", name: "Brave", win: "brave.exe", mac: "Brave Browser", scheme: "brave", prog: "bravehtml" },
  { id: "vivaldi", name: "Vivaldi", win: "vivaldi.exe", mac: "Vivaldi", scheme: "vivaldi", prog: "vivaldihtm" },
  { id: "opera", name: "Opera", win: "opera.exe", mac: "Opera", scheme: "opera", prog: "operastable" },
  { id: "helium", name: "Helium", win: "helium.exe", mac: "Helium", scheme: "chrome", prog: "helium" },
  { id: "chromium", name: "Chromium", win: "chromium.exe", mac: "Chromium", scheme: "chrome", prog: "chromium" },
  { id: "comet", name: "Comet", win: "comet.exe", mac: "Comet", scheme: "chrome", prog: "comethtm" },
];

/** Helium ships its program as chrome.exe, so a registered browser is told apart by its display name first. */
const kindOfName = (name: string) => KINDS.find((k) => name.toLowerCase().includes(k.id));

/** Runs a program and returns its output; replaced in tests. */
export type RunText = (file: string, args: readonly string[]) => Promise<string>;
const run: RunText = (file, args) =>
  new Promise((resolve) => execFile(file, [...args], { timeout: 4000, windowsHide: true, env: launchEnv(), maxBuffer: 1 << 21 }, (err, out) => resolve(err ? "" : String(out))));

/** `reg query` output as key path to values (the default value is named ""). */
export function parseRegQuery(text: string): Map<string, Record<string, string>> {
  const keys = new Map<string, Record<string, string>>();
  let cur: Record<string, string> | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) {
      cur = {};
      keys.set(line.trim(), cur);
      continue;
    }
    const m = /^\s+(.+?)\s+REG_\w+\s*(.*)$/.exec(line);
    if (m && cur) cur[m[1] === "(Default)" ? "" : m[1]!] = m[2]!.trim();
  }
  return keys;
}

/** The program in a registry command line: quoted, or everything up to the first .exe. */
export const commandExe = (cmd: string): string | null => /^"([^"]+)"/.exec(cmd)?.[1] ?? /^(.+?\.exe)/i.exec(cmd)?.[1] ?? null;

const baseName = (file: string) => file.split(/[\\/]/).pop()!.toLowerCase();
const kindOfExe = (file: string) => KINDS.find((k) => k.win === baseName(file));
const lowerPath = (file: string) => file.toLowerCase();
const viewOf = (k: Kind, exe: string, name = k.name): Browser => ({ id: k.id, name, exe, scheme: k.scheme });

/** Browsers registered under Software\Clients\StartMenuInternet: each entry's shell\open\command names its program. */
export function fromStartMenu(text: string): Browser[] {
  const keys = parseRegQuery(text);
  const out: Browser[] = [];
  for (const [key, values] of keys) {
    const m = /\\StartMenuInternet\\([^\\]+)\\shell\\open\\command$/i.exec(key);
    const exe = m && commandExe(values[""] ?? "");
    if (!m || !exe) continue;
    const head = [...keys].find(([k]) => k.toLowerCase().endsWith(`\\startmenuinternet\\${m[1]!.toLowerCase()}`));
    const shown = head?.[1][""] || m[1]!;
    const kind = kindOfName(shown) ?? kindOfExe(exe);
    if (kind) out.push(viewOf(kind, exe, shown));
  }
  return out;
}

/** Browsers listed under App Paths: the key is the program name and its default value the full path. */
export function fromAppPaths(text: string): Browser[] {
  const out: Browser[] = [];
  for (const [key, values] of parseRegQuery(text)) {
    const exe = commandExe(values[""] ?? "") ?? values[""];
    const kind = exe && /\\App Paths\\[^\\]+$/i.test(key) ? kindOfExe(exe) : undefined;
    if (kind && exe) out.push(viewOf(kind, exe));
  }
  return out;
}

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

/** One browser per id and per program, the first found; only programs that are still on disk. */
async function unique(found: Browser[]): Promise<Browser[]> {
  const seen = new Set<string>();
  const out: Browser[] = [];
  for (const b of found) {
    if (seen.has(b.id) || seen.has(lowerPath(b.exe)) || !(await exists(b.exe))) continue;
    seen.add(b.id).add(lowerPath(b.exe));
    out.push(b);
  }
  return out;
}

const HIVES = ["HKCU", "HKLM"] as const;

async function windowsBrowsers(runText: RunText): Promise<Browser[]> {
  const menu = HIVES.map((h) => runText("reg", ["query", `${h}\\Software\\Clients\\StartMenuInternet`, "/s"]));
  const paths = HIVES.map((h) => runText("reg", ["query", `${h}\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths`, "/s", "/ve"]));
  const [m, p] = await Promise.all([Promise.all(menu), Promise.all(paths)]);
  return unique([...m.flatMap(fromStartMenu), ...p.flatMap(fromAppPaths)]);
}

async function macBrowsers(): Promise<Browser[]> {
  const dirs = ["/Applications", path.join(os.homedir(), "Applications")];
  const out: Browser[] = [];
  for (const k of KINDS) for (const d of dirs) out.push(viewOf(k, path.join(d, `${k.mac}.app`)));
  return unique(out);
}

/** The installed Chromium-based browsers on this computer; empty on other systems. */
export async function detectBrowsers(platform: string = process.platform, runText: RunText = run): Promise<Browser[]> {
  if (platform === "win32") return windowsBrowsers(runText);
  return platform === "darwin" ? macBrowsers() : [];
}

/** The id of the browser the system opens web links with, when it is one of ours (Windows only). */
export async function defaultBrowserId(platform: string = process.platform, runText: RunText = run): Promise<string | null> {
  if (platform !== "win32") return null;
  const out = await runText("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice", "/v", "ProgId"]);
  const prog = /ProgId\s+REG_SZ\s+(\S+)/i.exec(out)?.[1]?.toLowerCase();
  return (prog && KINDS.find((k) => prog.startsWith(k.prog))?.id) || null;
}

/** The browser to preselect: the last one used, else the system default, else Chrome, else Edge, else the first. */
export function pickBrowser(found: readonly Browser[], last: string, system: string | null): string | null {
  const has = (id: string | null) => found.find((b) => b.id === id)?.id;
  return has(last) ?? has(system) ?? has("chrome") ?? has("edge") ?? found[0]?.id ?? null;
}
