import type { Voice } from "@speakkit/protocol";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/voices";

interface VoicesState {
  voices: Voice[];
  /** Whether main has answered with the list. */
  loaded: boolean;
  error: string;
  query: string;
  /** "" means all. */
  accent: Voice["lang"] | "";
}

type VoicesAction = { type: "loaded"; voices: Voice[] } | { type: "failed"; message: string } | { type: "query"; query: string } | { type: "accent"; accent: VoicesState["accent"] };

export const initVoices = (): VoicesState => ({ voices: [], loaded: false, error: "", query: "", accent: "" });

export function voicesReducer(s: VoicesState, a: VoicesAction): VoicesState {
  switch (a.type) {
    case "loaded":
      return { ...s, voices: a.voices, loaded: true, error: "" };
    case "failed":
      return { ...s, error: a.message };
    case "query":
      return { ...s, query: a.query };
    case "accent":
      return { ...s, accent: a.accent };
    default: {
      const unreachable: never = a;
      return unreachable;
    }
  }
}

/** Voices whose name or traits contain the query (any case) and that have the chosen accent ("" for any). */
export function filterVoices(voices: Voice[], query: string, accent: VoicesState["accent"] = ""): Voice[] {
  const q = query.toLowerCase();
  return voices.filter((v) => (!q || `${v.name} ${v.traits ?? ""}`.toLowerCase().includes(q)) && (!accent || v.lang === accent));
}

const RECOMMENDED = ["af_heart", "af_bella", "bf_emma", "am_michael"];

/** The four voices shown first (with the default ahead of them when it is another one), and all the others. */
export function splitVoices(voices: Voice[], chosen: string): { top: Voice[]; more: Voice[] } {
  const ids = RECOMMENDED.includes(chosen) ? RECOMMENDED : [chosen, ...RECOMMENDED];
  const top = ids.flatMap((id) => voices.filter((v) => v.id === id));
  return { top, more: voices.filter((v) => !top.includes(v)) };
}

export const previewText = (name: string): string => `Hello, I am ${name}. This is how I sound when reading to you.`;

export const langLabel = (v: Voice): string => at(v.lang === "en-US" ? "v.f.en-US" : "v.f.en-GB");

/** "American English, woman" */
export const voiceLine = (v: Voice): string => at(v.gender === "female" ? "v.row.female" : "v.row.male", { accent: langLabel(v) });
