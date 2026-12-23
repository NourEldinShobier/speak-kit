import { app, BrowserWindow, clipboard, dialog, shell } from "electron";
import path from "node:path";
import { open, readFile, stat } from "node:fs/promises";
import type { FilePorts } from "./decode";
import type { TranscriptsPorts } from "./service";
import { at } from "../../shared/i18n";
import "../../shared/i18n/packs/main";

/** What a test sets instead of using the real file chooser, the recycle bin and the clipboard, and what it reads back. */
export class TestSwitches {
  nextPick: string | null | undefined;
  readonly recycled: string[] = [];
  copied = "";
}

/** Files on the disk. The first bytes are read without reading the whole file. */
export function diskFiles(decodeInPage: FilePorts["decodeInPage"]): FilePorts {
  return {
    stat: (f) => stat(f).then((s) => (s.isFile() ? { size: s.size } : undefined)),
    async head(f, n) {
      const h = await open(f, "r");
      try {
        const buf = new Uint8Array(n);
        const { bytesRead } = await h.read(buf, 0, n, 0);
        return buf.subarray(0, bytesRead);
      } finally {
        await h.close();
      }
    },
    read: (f) => readFile(f),
    decodeInPage,
    pause: () => new Promise((r) => setImmediate(r)),
  };
}

const audioFilters = () => [
  { name: at("filter.audio"), extensions: ["wav", "mp3", "m4a", "mp4", "flac", "ogg", "oga", "opus", "aac"] },
  { name: at("filter.allFiles"), extensions: ["*"] },
];

/** The file chooser; with the test hook on, a test's answer replaces the dialog. */
export function dialogs(test: boolean, sw: TestSwitches): TranscriptsPorts["dialog"] {
  const answer = async (options: Electron.OpenDialogOptions): Promise<string | null> => {
    const r = await dialog.showOpenDialog(options);
    return r.canceled ? null : (r.filePaths[0] ?? null);
  };
  return {
    pickFile: async () => (test && sw.nextPick !== undefined ? sw.nextPick : answer({ properties: ["openFile"], filters: audioFilters() })),
    // With the test hook on, the next test answer is the file to write; none means the dialog was closed.
    async pickSave(name, ext) {
      if (test) return sw.nextPick ?? undefined;
      const opts = { defaultPath: path.join(app.getPath("documents"), name), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] };
      const w = BrowserWindow.getFocusedWindow();
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
      return r.canceled ? undefined : r.filePath;
    },
  };
}

/** The recycle bin and the clipboard; with the test hook on they are recorded instead. */
export function systemPorts(test: boolean, sw: TestSwitches): Pick<TranscriptsPorts, "shell" | "clipboard"> {
  return {
    shell: {
      trash: async (file) => (test ? void sw.recycled.push(file) : shell.trashItem(file)),
      reveal: (file) => void (test || shell.showItemInFolder(file)),
    },
    clipboard: { writeText: (t) => (test ? void (sw.copied = t) : clipboard.writeText(t)) },
  };
}
