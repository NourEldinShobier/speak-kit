import { open, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { encodeWav16k, exportMarkdown, exportText, type Transcripts } from "@speakkit/transcripts";
import { at } from "../../shared/i18n";
import "../../shared/i18n/packs/main";
import { isIllegal } from "../../shared/export";
import { MEETING_RATE, type ExportKind, type Saved, type SpeakerLabels } from "../../shared/meetings/contract";

const CHUNK_SEC = 30;
/** `encodeWav16k` writes the plain 44-byte header. */
const HEADER = 44;

export interface FilePorts {
  /** The save dialog; undefined when the person closed it. */
  pickSave(name: string, ext: string): Promise<string | undefined>;
  reveal(file: string): void;
}

/** A title as a file name. */
export const fileName = (title: string, ext: string) => {
  // Every rejected character becomes a slash (rejected itself, so it stands for nothing else), and each run of them one space.
  const marked = [...title].map((c) => (isIllegal(c) ? "/" : c)).join("");
  return `${marked.replaceAll(/\/+/g, " ").trim().slice(0, 80) || "meeting"}.${ext}`;
};

/** Asks where to save, then writes; `file` is set only when it was written. */
export async function saveAs(ports: Pick<FilePorts, "pickSave">, { title, ext }: { title: string; ext: string }, data: () => Promise<string | Uint8Array>): Promise<{ saved: Saved; file?: string }> {
  const file = await ports.pickSave(fileName(title, ext), ext);
  if (!file) return { saved: { ok: false, canceled: true } };
  try {
    await writeFile(file, await data());
  } catch {
    return { saved: { ok: false, canceled: false } };
  }
  return { saved: { ok: true, name: path.basename(file), folder: path.basename(path.dirname(file)) }, file };
}

async function readPcm(file: string, from: number, count: number): Promise<Int16Array> {
  const f = await open(file, "r");
  try {
    const bytes = Buffer.alloc(count * 2);
    const { bytesRead } = await f.read(bytes, 0, bytes.length, HEADER + from * 2);
    return new Int16Array(bytes.buffer, bytes.byteOffset, bytesRead >> 1).slice();
  } finally {
    await f.close();
  }
}

/** Both sides as one track: added sample by sample and clipped. */
export function mix(tracks: readonly Int16Array[]): Int16Array {
  const out = new Int16Array(Math.max(0, ...tracks.map((t) => t.length)));
  for (let i = 0; i < out.length; i++)
    out[i] = Math.max(
      -32768,
      Math.min(
        32767,
        tracks.reduce((n, t) => n + (t[i] ?? 0), 0),
      ),
    );
  return out;
}

export function createMeetingFiles(library: Promise<Transcripts>, ports: FilePorts) {
  let last: string | undefined;

  async function save(title: string, ext: string, data: () => Promise<string | Uint8Array>): Promise<Saved> {
    const { saved, file } = await saveAs(ports, { title, ext }, data);
    if (file) last = file;
    return saved;
  }

  async function audioChunk(id: string, fromSec: number): Promise<Int16Array | null> {
    const files = await (await library).audioFiles(id);
    const from = Math.floor(fromSec * MEETING_RATE);
    const out = mix(await Promise.all(files.map((f) => readPcm(f, from, CHUNK_SEC * MEETING_RATE))));
    return out.length ? out : null;
  }

  return {
    audioChunk,
    async saveTranscript(id: string, kind: ExportKind, names: SpeakerLabels): Promise<Saved> {
      const lib = await library;
      const d = await lib.get(id);
      // Notes that cannot be read stop the export: a file without them would look complete.
      const typed = await lib.typedNotes(id).catch(() => {
        // The result says it: the export answers that it failed.
      });
      if (!d || typed === undefined) return { ok: false, canceled: false };
      const own = typed ? { text: typed, heading: at("meeting.yourNotes"), transcriptHeading: at("meeting.transcript") } : undefined;
      return save(d.title, kind, async () => (kind === "md" ? exportMarkdown : exportText)(d, { ...names, others: d.othersName ?? names.others }, own));
    },
    async saveAudio(id: string): Promise<Saved> {
      const t = await library;
      const d = await t.get(id);
      const files = await t.audioFiles(id);
      if (!d || !files.length) return { ok: false, canceled: false };
      return save(d.title, "wav", async () => {
        const all = await Promise.all(files.map(async (f) => new Int16Array(Uint8Array.from((await readFile(f)).subarray(HEADER)).buffer)));
        return encodeWav16k(mix(all));
      });
    },
    showSaved: () => {
      if (last) ports.reveal(last);
    },
    editLine: async (id: string, index: number, text: string) => (await library).editSegment(id, index, text),
  };
}
