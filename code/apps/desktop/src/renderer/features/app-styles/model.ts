import { normalizeSite, TEMPLATE_IDS, type CustomStyle } from "@speakkit/dictation";
import type { Translator } from "../../i18n";

export type AppKind = "app" | "site";
export type AppStyles = Readonly<Record<string, string>>;

/** Programs offered in the add dialog; the person can type any other program name. */
export const SUGGESTED = ["slack", "outlook", "teams", "discord", "code", "cursor", "chrome", "notepad", "winword", "windowsterminal"] as const;
const COMMON: readonly string[] = ["tidy", "message", "email", "formal", "notes"];

const NAMES: Record<string, string> = { code: "VS Code", windowsterminal: "Windows Terminal", winword: "Word", powershell: "PowerShell", chrome: "Chrome", msedge: "Edge", firefox: "Firefox" };

/** A name with a dot is a site host; anything else is a program name. */
export const kindOf = (app: string): AppKind => (app.includes(".") ? "site" : "app");
export const labelOf = (app: string): string => (kindOf(app) === "site" ? app : (NAMES[app] ?? app.charAt(0).toUpperCase() + app.slice(1)));

/** Rows in name order, so a change of style never moves a row. */
export const rowsOf = (styles: AppStyles) =>
  Object.entries(styles)
    .map(([id, style]) => ({ id, style, name: labelOf(id), kind: kindOf(id) }))
    .sort((x, y) => x.name.localeCompare(y.name));
export type AppRow = ReturnType<typeof rowsOf>[number];

export interface StyleOption {
  id: string;
  name: string;
  line: string;
}
export type StyleGroups = { label: string; items: StyleOption[] }[];

/** Every style that can be picked: the common built-ins, the other built-ins, then the person's own. */
export function styleGroups(t: Translator["t"], custom: readonly CustomStyle[]): StyleGroups {
  const builtIn = (id: (typeof TEMPLATE_IDS)[number]) => ({ id, name: t(`apps.style.${id}`), line: t(`apps.line.${id}`) });
  return [
    { label: t("apps.styles.common"), items: TEMPLATE_IDS.filter((id) => COMMON.includes(id)).map(builtIn) },
    { label: t("apps.styles.more"), items: TEMPLATE_IDS.filter((id) => !COMMON.includes(id)).map(builtIn) },
    { label: t("apps.styles.yours"), items: custom.map((c) => ({ id: c.id, name: c.name, line: c.line })) },
  ].filter((g) => g.items.length > 0);
}

export type NameResult = { ok: true; id: string } | { ok: false; error: "empty" | "bad-site" | "exists" };

/** What is stored for what the person typed or picked: a program name without .exe, or a site host. */
export function nameFor(kind: AppKind, input: string, styles: AppStyles): NameResult {
  const id =
    kind === "site"
      ? normalizeSite(input)
      : input
          .trim()
          .toLowerCase()
          .replace(/\.exe$/, "");
  if (!id) return { ok: false, error: kind === "site" && input.trim() ? "bad-site" : "empty" };
  if (kind === "site" && !id.includes(".")) return { ok: false, error: "bad-site" };
  if (kind === "app" && id.includes(".")) return { ok: false, error: "empty" };
  return id in styles ? { ok: false, error: "exists" } : { ok: true, id };
}

export const withStyle = (styles: AppStyles, app: string, style: string): Record<string, string> => ({ ...styles, [app]: style });
export const without = (styles: AppStyles, app: string): Record<string, string> => Object.fromEntries(Object.entries(styles).filter(([k]) => k !== app));
