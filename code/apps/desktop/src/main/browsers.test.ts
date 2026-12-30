import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { commandExe, defaultBrowserId, detectBrowsers, fromAppPaths, fromStartMenu, parseRegQuery, pickBrowser, type Browser, type RunText } from "./browsers";

const MENU = (dir: string) => `
HKEY_LOCAL_MACHINE\\Software\\Clients\\StartMenuInternet\\Google Chrome
    (Default)    REG_SZ    Google Chrome
    IconsVisible    REG_DWORD    0x1

HKEY_LOCAL_MACHINE\\Software\\Clients\\StartMenuInternet\\Google Chrome\\shell\\open\\command
    (Default)    REG_SZ    "${dir}\\Chrome\\chrome.exe"

HKEY_LOCAL_MACHINE\\Software\\Clients\\StartMenuInternet\\IEXPLORE.EXE
    (Default)    REG_SZ    Internet Explorer

HKEY_LOCAL_MACHINE\\Software\\Clients\\StartMenuInternet\\IEXPLORE.EXE\\shell\\open\\command
    (Default)    REG_SZ    ${dir}\\Internet Explorer\\iexplore.exe

HKEY_CURRENT_USER\\Software\\Clients\\StartMenuInternet\\Helium.WCKUEUIFPIRK6GQKKNHQAIAQOM
    (Default)    REG_SZ    Helium

HKEY_CURRENT_USER\\Software\\Clients\\StartMenuInternet\\Helium.WCKUEUIFPIRK6GQKKNHQAIAQOM\\shell\\open\\command
    (Default)    REG_SZ    "${dir}\\Helium\\Application\\chrome.exe"
`;
const PATHS = (dir: string) => `
HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe
    (Default)    REG_SZ    ${dir}\\Chrome\\chrome.exe

HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe
    (Default)    REG_SZ    ${dir}\\Edge\\msedge.exe

HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\winword.exe
    (Default)    REG_SZ    ${dir}\\Office\\winword.exe
`;

describe("parseRegQuery", () => {
  it("reads keys and values, the default value under the name ''", () => {
    const keys = parseRegQuery(MENU("C:\\x"));
    expect(keys.get("HKEY_LOCAL_MACHINE\\Software\\Clients\\StartMenuInternet\\Google Chrome")).toEqual({ "": "Google Chrome", IconsVisible: "0x1" });
    expect(keys.size).toBe(6);
  });
  it("copes with CRLF line ends and empty output", () => {
    expect(parseRegQuery("HKEY_X\\a\r\n    (Default)    REG_SZ    v\r\n").get("HKEY_X\\a")).toEqual({ "": "v" });
    expect(parseRegQuery("").size).toBe(0);
  });
});

describe("commandExe", () => {
  it("takes the quoted program, or everything up to .exe", () => {
    expect(commandExe('"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --flag')).toBe("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
    expect(commandExe("C:\\Program Files\\Internet Explorer\\iexplore.exe -extoff")).toBe("C:\\Program Files\\Internet Explorer\\iexplore.exe");
    expect(commandExe("not a program")).toBeNull();
  });
});

describe("fromStartMenu and fromAppPaths", () => {
  it("names Helium by its entry although its program is chrome.exe, and skips other browsers", () => {
    expect(fromStartMenu(MENU("C:\\x"))).toEqual([
      { id: "chrome", name: "Google Chrome", exe: "C:\\x\\Chrome\\chrome.exe", scheme: "chrome" },
      { id: "helium", name: "Helium", exe: "C:\\x\\Helium\\Application\\chrome.exe", scheme: "chrome" },
    ]);
  });
  it("maps App Paths program names to browsers and their page scheme", () => {
    expect(fromAppPaths(PATHS("C:\\x")).map((b) => [b.id, b.scheme])).toEqual([
      ["chrome", "chrome"],
      ["edge", "edge"],
    ]);
  });
});

describe("detectBrowsers", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "sk-browsers-"));
    for (const f of ["Chrome\\chrome.exe", "Edge\\msedge.exe"]) {
      const file = path.join(dir, ...f.split("\\"));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, "");
    }
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  const runner = (): RunText => async (_file, args) => {
    const hklm = args[1]!.startsWith("HKLM");
    if (!hklm) return "";
    return args[1]!.includes("StartMenuInternet") ? MENU(dir) : PATHS(dir);
  };

  it("lists each installed browser once, only when its program exists", async () => {
    const found = await detectBrowsers("win32", runner());
    expect(found.map((b) => b.id)).toEqual(["chrome", "edge"]); // Helium's folder was not created, so it is dropped
  });
  it("finds nothing on Linux and never throws on empty registry output", async () => {
    expect(await detectBrowsers("linux", runner())).toEqual([]);
    expect(await detectBrowsers("win32", async () => "")).toEqual([]);
  });
  it("reads the system default from the https ProgId", async () => {
    const run: RunText = async () => "\r\nHKEY_CURRENT_USER\\...\\UserChoice\r\n    ProgId    REG_SZ    HeliumHTM.ABC\r\n";
    expect(await defaultBrowserId("win32", run)).toBe("helium");
    expect(await defaultBrowserId("win32", async () => "    ProgId    REG_SZ    FirefoxURL-1\r\n")).toBeNull();
    expect(await defaultBrowserId("darwin", run)).toBeNull();
  });
});

describe("pickBrowser", () => {
  const b = (id: string): Browser => ({ id, name: id, exe: id, scheme: "chrome" });
  it("prefers the last choice, then the system browser, then Chrome, then Edge, then the first", () => {
    const all = [b("helium"), b("edge"), b("chrome")];
    expect(pickBrowser(all, "edge", "helium")).toBe("edge");
    expect(pickBrowser(all, "gone", "helium")).toBe("helium");
    expect(pickBrowser(all, "", null)).toBe("chrome");
    expect(pickBrowser([b("helium"), b("edge")], "", "comet")).toBe("edge");
    expect(pickBrowser([b("helium")], "", null)).toBe("helium");
    expect(pickBrowser([], "", null)).toBeNull();
  });
});
