import { exportMarkdown, exportText, type Transcripts } from "@speakkit/transcripts";
import type { ExportKind, Saved } from "../../shared/meetings/contract";
import { saveAs, type FilePorts } from "../meetings";

/** Saving an imported file's transcript as .txt or .md. It needs no audio, so it works after the audio is deleted. */
export function createTranscriptFiles(library: Promise<Transcripts>, ports: FilePorts) {
  let last: string | undefined;
  return {
    async saveTranscript(id: string, kind: ExportKind): Promise<Saved> {
      const d = await (await library).get(id);
      if (!d || d.kind !== "file" || d.status !== "done" || !d.segments.some((s) => s.text.trim())) return { ok: false, canceled: false };
      // An imported file has no sides, so no line carries a speaker name.
      const names = { you: "", others: "" };
      const { saved, file } = await saveAs(ports, { title: d.title, ext: kind }, async () => (kind === "md" ? exportMarkdown : exportText)(d, names));
      if (file) last = file;
      return saved;
    },
    showSaved: () => {
      if (last) ports.reveal(last);
    },
  };
}
