import { Banner, Button } from "@speakkit/ui";
import { useState } from "react";
import type { MoveResult, PermissionsStatus } from "../../../shared/permissions/contract";
import { useT } from "../../i18n";
import { usePermissions } from "./usePermissions";

/** What to say about the Mac's own situation; both are absent off macOS, so nothing shows on Windows. Pure, for tests. */
export function macNotices(status: PermissionsStatus | null): { secureInput: boolean; misplaced: boolean } {
  const mac = status?.platform === "darwin";
  return { secureInput: mac && status.secureInput === true, misplaced: mac && status.misplaced === true };
}

/** The shortcut hears nothing while another app holds Secure Input; the line goes by itself when the status says it is over. */
export function SecureInputNote() {
  const { t } = useT();
  return macNotices(usePermissions()).secureInput ? <Banner tone="info">{t("mac.secureInput")}</Banner> : null;
}

const FAIL_KEY = { exists: "mac.moveExists", failed: "mac.moveFailed" } as const;

/** Asks to move the app into Applications. The move happens only on the click; a refusal or an existing copy is said plainly. */
export function MoveToApplications() {
  const { t } = useT();
  const status = usePermissions();
  const [result, setResult] = useState<MoveResult | null>(null);
  if (!macNotices(status).misplaced) return null;
  const failed = result === "exists" || result === "failed" ? FAIL_KEY[result] : null;
  return (
    <Banner
      tone={failed ? "warning" : "info"}
      action={
        <Button variant="primary" onClick={() => void window.speakkitPermissions?.moveToApplications().then(setResult)}>
          {t("mac.moveButton")}
        </Button>
      }
    >
      {failed ? t(failed) : t("mac.move")}
    </Banner>
  );
}
