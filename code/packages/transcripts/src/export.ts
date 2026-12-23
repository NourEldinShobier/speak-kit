import { clock } from "./text";
import type { Segment, Speaker } from "./types";

export interface ExportDoc {
  title: string;
  segments: readonly Segment[];
}

/** The person's own notes for the file, with the two headings in their language. */
export interface ExportNotes {
  text: string;
  heading: string;
  transcriptHeading: string;
}

/** What to call each side of a meeting, in the person's language. */
export type SpeakerNames = Record<Speaker, string>;

const oneLine = (text: string) => text.replaceAll(/\s+/g, " ").trim();

const lines = ({ segments }: ExportDoc, names: SpeakerNames) =>
  segments.map((s) => ({ at: clock(s.start), who: s.speaker ? names[s.speaker] : undefined, text: oneLine(s.text) })).filter((l) => l.text);

/** The typed text with plain line ends and no blank edges. */
const tidy = (text: string) => text.replaceAll(/\r\n?/g, "\n").replaceAll(/^\s*\n|\s+$/g, "");

/** A transcript as a .txt file: the title, typed notes under their heading when there are any, then one "[time] Name: words" paragraph per line. */
export function exportText(doc: ExportDoc, names: SpeakerNames, notes?: ExportNotes): string {
  const typed = tidy(notes?.text ?? "");
  return `${[oneLine(doc.title), ...(notes && typed ? [notes.heading, typed, notes.transcriptHeading] : []), ...lines(doc, names).map((l) => `[${l.at}] ${l.who ? `${l.who}: ` : ""}${l.text}`)].join("\n\n")}\n`;
}

const escape = (text: string) => text.replaceAll(/[\\`*_[\]<>~&]/g, "\\$&");

/** Typed notes as Markdown: every line break stays, and only a list keeps its meaning. */
const typedMarkdown = (text: string) =>
  text
    .split("\n")
    .map((l) => escape(l).replace(/^(\s*)#/, "$1\\#"))
    .join("  \n")
    .replaceAll(/^ +$/gm, "");

/** The same as a .md file, with what was said escaped so it cannot turn into formatting. */
export function exportMarkdown(doc: ExportDoc, names: SpeakerNames, notes?: ExportNotes): string {
  const typed = tidy(notes?.text ?? "");
  const own = notes && typed ? [`## ${escape(notes.heading)}`, typedMarkdown(typed), `## ${escape(notes.transcriptHeading)}`] : [];
  const body = lines(doc, names).map((l) => `**\\[${l.at}\\]${l.who ? ` ${escape(l.who)}:` : ""}** ${escape(l.text)}`);
  return `${[`# ${escape(oneLine(doc.title)).replace(/#$/, "\\#")}`, ...own, ...body].join("\n\n")}\n`;
}
