import type { Voice } from "@speakkit/protocol";
import { at } from "../shared/i18n";
import "../shared/i18n/packs/voices";

export const langLabel = (v: Voice): string => at(v.lang === "en-US" ? "v.f.en-US" : "v.f.en-GB");

/** "American English, woman" */
export const voiceLine = (v: Voice): string => at(v.gender === "female" ? "v.row.female" : "v.row.male", { accent: langLabel(v) });
