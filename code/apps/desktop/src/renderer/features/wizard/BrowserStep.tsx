import { useState } from "react";
import { Banner, Button, Icon } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import { change } from "../../change";
import { useT } from "../../i18n";
import { ExtensionStatus, InstallExtension } from "../extension";
import { Back, Foot, Frame } from "./Frame";
import { connectPhase } from "./model";

/** Step 3: the Chrome extension pairs by itself; Finish ends setup. */
export function BrowserStep({ s, onBack }: { s: AppState; onBack(): void }) {
  const { t } = useT();
  const [adding, setAdding] = useState(false);
  const connected = connectPhase(s.pairing.lastSeenMs) === "connected";
  const [err, setErr] = useState("");
  const finish = (skipped: boolean) =>
    change({ setupDone: true, setupSkipped: skipped, setupStep: 0 }).catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
  return (
    <Frame
      at={2}
      title={t("setup.browserTitle")}
      sub={connected ? t("setup.browserSub") : t("setup.browserSubLater")}
      foot={
        <Foot back={<Back onClick={onBack} />}>
          {!connected && (
            <Button variant="ghost" onClick={() => void finish(true)}>
              {t("setup.skip")}
            </Button>
          )}
          <Button variant="primary" size="lg" onClick={() => void finish(!connected)}>
            {t("setup.finish")}
          </Button>
        </Foot>
      }
    >
      <div className="lm-card sk-card">
        <div className="sk-row">
          <span className={`sk-tile ${connected ? "sk-tile--green" : "sk-tile--blue"}`}><Icon name="world" size={18} /></span>
          <div className="sk-row__text">
            <strong>{t("setup.extName")}</strong>
            <span>{connected ? t("setup.extPaired") : t("setup.extAuto")}</span>
          </div>
          {connected ? (
            <span className="sk-chip-tag sk-chip-tag--green">{t("setup.extConnected")}</span>
          ) : (
            <Button onClick={() => setAdding((a) => !a)}>{t("setup.addExt")}</Button>
          )}
        </div>
      </div>
      {err && <Banner tone="error" title={t("setup.saveFailed")}>{err}</Banner>}
      {connected && <ExtensionStatus />}
      {adding && !connected && <InstallExtension pairing={s.pairing} />}
    </Frame>
  );
}
