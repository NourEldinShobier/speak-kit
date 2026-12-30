import type { APPS } from "./apps";
import type { TIDYING } from "./tidying";
import type { EXPORT } from "./export";
import type { HOME } from "./home";
import type { LIBRARY } from "./library";
import type { MAIN } from "./main";
import type { SETTINGS } from "./settings";
import type { VOICES } from "./voices";
import type { DICTPAGES } from "./dictpages";
import type { DICTPARTS } from "./dictparts";
import type { SHELL } from "./shell";
import type { SPEECH } from "./speech";
import type { MEETINGS } from "./meetings";

/** The keys of every pack. The English of a pack loads with the code that uses it; the other languages carry all of them in their tables. */
export type PackKey =
  | keyof typeof SHELL
  | keyof typeof TIDYING
  | keyof typeof APPS
  | keyof typeof EXPORT
  | keyof typeof LIBRARY
  | keyof typeof HOME
  | keyof typeof MAIN
  | keyof typeof SETTINGS
  | keyof typeof VOICES
  | keyof typeof DICTPAGES
  | keyof typeof DICTPARTS
  | keyof typeof SPEECH
  | keyof typeof MEETINGS;
