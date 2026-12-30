import { Banner, Button } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { useT } from "../../i18n";
import { dictation, platformName } from "./api";
import { failureTime, listenerStatus } from "./listener-model";
import { SecureInputNote } from "./MacNotices";
import { PermissionGuide } from "./PermissionGuide";
import { hotkeyFailedCopy } from "./permissions-model";
import { usePermissions } from "./usePermissions";

/** Only when the shortcut cannot work: said right under the status card, where it is seen first. */
export function Problems({ s }: { s: DictationStatus }) {
  const { t } = useT();
  const permissions = usePermissions();
  const l = listenerStatus(s);
  const failed = hotkeyFailedCopy(platformName(), permissions?.guides.dictation.next ?? null, t);
  const f = s.lastFailure;
  return (
    <>
      {!s.supported && (
        <Banner tone="info" title={t("dp.unsupported")}>
          {null}
        </Banner>
      )}
      {s.hotkeyFailed && (
        <Banner tone="error" title={failed.title}>
          {failed.text}
        </Banner>
      )}
      {!s.hotkeyFailed && l.tone === "problem" && s.mic.kind !== "none" && (
        <Banner tone="error" title={l.label}>
          {l.detail}
        </Banner>
      )}
      <SecureInputNote />
      <PermissionGuide status={permissions} onAct={(id, action) => void (action === "request" ? window.speakkitPermissions?.request(id) : window.speakkitPermissions?.openSettings(id))} />
      {f && (
        <Banner
          tone="error"
          title={`${t("dp.problem")}: ${f.text}`}
          action={
            <span className="dict-status__acts">
              {f.retry && <Button onClick={() => dictation.hudAction("retry")}>{t("dp.tryAgain")}</Button>}
              <Button onClick={() => dictation.hudAction("dismiss")}>{t("dp.dismiss")}</Button>
            </span>
          }
        >
          {failureTime(f.at, Date.now())}
        </Banner>
      )}
    </>
  );
}
