import { Banner, Button } from "@speakkit/ui";
import type { PermissionId } from "../../../shared/permissions/channels";
import { hotkeyPermissionsReady } from "../../../shared/permissions/guide";
import type { PermissionsStatus } from "../../../shared/permissions/contract";
import { useT } from "../../i18n";
import { permissionLabel, stepStatus } from "../dictation/permissions-model";
import { usePermissions } from "../dictation/usePermissions";

const ROWS: readonly PermissionId[] = ["input-monitoring", "accessibility"];

/** Where the Mac rows of setup stand: hidden off macOS, "restart" once both are allowed but the key listener still did not start. Pure, for tests. */
export function macRows(status: PermissionsStatus | null, hotkeyFailed: boolean): { show: boolean; restart: boolean } {
  if (status?.platform !== "darwin") return { show: false, restart: false };
  return { show: true, restart: hotkeyFailed && hotkeyPermissionsReady(status.states) };
}

/** macOS only: the two permissions the hotkey needs, each with why and an Allow button. The status is pushed again whenever the window gets focus, so a switch flipped in System Settings shows at once. Setup can be finished without them. */
export function MacPermissions({ hotkeyFailed }: { hotkeyFailed: boolean }) {
  const { t } = useT();
  const status = usePermissions();
  const { show, restart } = macRows(status, hotkeyFailed);
  if (!status || !show) return null;
  const bridge = window.speakkitPermissions;
  if (restart)
    return (
      <Banner
        tone="info"
        title={t("setup.restartTitle")}
        action={
          <Button variant="primary" onClick={() => void bridge?.restart()}>
            {t("setup.restart")}
          </Button>
        }
      >
        {t("setup.restartBody")}
      </Banner>
    );
  const open = status.guides.dictation.steps.filter((s) => ROWS.includes(s.id) && s.action !== "none");
  if (open.length === 0) return null;
  return (
    <Banner tone="info" title={t("setup.macPermsTitle")}>
      <p>{t("setup.macPermsNote")}</p>
      <ul className="dict-perms" data-testid="mac-permissions">
        {open.map((s) => (
          <li key={s.id} className="dict-perms__row">
            <div className="dict-perms__text">
              <b>{permissionLabel(s.id, t).name}</b>
              <span>{`${permissionLabel(s.id, t).why} ${stepStatus(s, t)}.`}</span>
            </div>
            <Button variant="primary" onClick={() => void (s.action === "request" ? bridge?.request(s.id) : bridge?.openSettings(s.id))}>
              {s.action === "request" ? t("perm.allow") : t("perm.openSettings")}
            </Button>
          </li>
        ))}
      </ul>
    </Banner>
  );
}
