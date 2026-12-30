import type { PermissionId } from "../../../shared/permissions/channels";
import type { GuideStep } from "../../../shared/permissions/guide";
import type { StringKey } from "../../../shared/i18n";
import type { Translator } from "../../i18n";

type T = Translator["t"];

export const permissionLabel = (id: PermissionId, t: T) => ({ name: t(`perm.${id}` as StringKey), why: t(`perm.${id}.why` as StringKey) });

export const stepButton = (s: GuideStep, t: T): string | null => ({ request: t("perm.allow"), "open-settings": t("perm.openSettings"), none: null })[s.action];

export const stepStatus = (s: GuideStep, t: T): string => {
  if (s.action === "none") return t("perm.allowed");
  if (s.state === "denied") return t("perm.blocked");
  return s.state === "restricted" ? t("perm.restricted") : t("perm.notYet");
};

/** The hotkey banner: on a Mac it names the permission that is still missing, because a refused key tap is almost always that. */
export function hotkeyFailedCopy(platform: string, pending: GuideStep | null, t: T): { title: string; text: string } {
  const key = pending && (pending.id === "input-monitoring" || pending.id === "accessibility") ? pending : null;
  if (platform === "darwin" && key) return { title: t("perm.hotkeyAllowTitle"), text: t("perm.hotkeyAllowText", { name: permissionLabel(key.id, t).name }) };
  return { title: t("perm.hotkeyFailTitle"), text: t("perm.hotkeyFailText") };
}
