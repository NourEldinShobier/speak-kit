import { clock } from "./text";
import type { Segment, Speaker } from "./types";

export interface ExportDoc {
  title: string;
  segments: readonly Segment[];
}

/** What to call each side of a meeting, in the person's language. */
export type SpeakerNames = Record<Speaker, string>;

const oneLine = (text: string) => text.replaceAll(/\s+/g, " ").trim();

const lines = ({ segments }: ExportDoc, names: SpeakerNames) =>
  segments.map((s) => ({ at: clock(s.start), who: s.speaker ? names[s.speaker] : undefined, text: oneLine(s.text) })).filter((l) => l.text);

/** A transcript as a .txt file: the title, then one "[time] Name: words" paragraph per line. */
export function exportText(doc: ExportDoc, names: SpeakerNames): string {
  return `${[oneLine(doc.title), ...lines(doc, names).map((l) => `[${l.at}] ${l.who ? `${l.who}: ` : ""}${l.text}`)].join("\n\n")}\n`;
}

const escape = (text: string) => text.replaceAll(/[\\`*_[\]<>]/g, "\\$&");

/** The same as a .md file, with what was said escaped so it cannot turn into formatting. */
export function exportMarkdown(doc: ExportDoc, names: SpeakerNames): string {
  const body = lines(doc, names).map((l) => `**\\[${l.at}\\]${l.who ? ` ${escape(l.who)}:` : ""}** ${escape(l.text)}`);
  return `${[`# ${escape(oneLine(doc.title))}`, ...body].join("\n\n")}\n`;
}
