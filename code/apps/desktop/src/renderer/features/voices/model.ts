import type { Voice } from "@speakkit/protocol";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/voices";

interface VoicesState {
  voices: Voice[];
  error: string;
  query: string;
  /** "" means all. */
  accent: Voice["lang"] | "";
  quality: Voice["quality"] | "";
}

type VoicesAction =
  | { type: "loaded"; voices: Voice[] }
  | { type: "failed"; message: string }
  | { type: "query"; query: string }
  | { type: "accent"; accent: VoicesState["accent"] }
  | { type: "quality"; quality: VoicesState["quality"] };

export const initVoices = (): VoicesState => ({ voices: [], error: "", query: "", accent: "", quality: "" });

export function voicesReducer(s: VoicesState, a: VoicesAction): VoicesState {
  switch (a.type) {
    case "loaded":
      return { ...s, voices: a.voices, error: "" };
    case "failed":
      return { ...s, error: a.message };
    case "query":
      return { ...s, query: a.query };
    case "accent":
      return { ...s, accent: a.accent };
    case "quality":
      return { ...s, quality: a.quality };
    default: {
      const unreachable: never = a;
      return unreachable;
    }
  }
}

/** Voices whose name or traits contain the query (any case) and that have the chosen accent and quality ("" for any). */
export function filterVoices(voices: Voice[], query: string, accent: VoicesState["accent"] = "", quality: VoicesState["quality"] = ""): Voice[] {
  const q = query.toLowerCase();
  return voices.filter((v) => (!q || `${v.name} ${v.traits ?? ""}`.toLowerCase().includes(q)) && (!accent || v.lang === accent) && (!quality || v.quality === quality));
}

export const previewText = (name: string): string => `Hello, I am ${name}. This is how I sound when reading to you.`;

export const langLabel = (v: Voice): string => at(v.lang === "en-US" ? "v.f.en-US" : "v.f.en-GB");
