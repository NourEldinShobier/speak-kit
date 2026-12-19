import { useEffect, useState } from "react";
import { Banner, Button, Select, StatusPill } from "@speakkit/ui";
import type { ExtensionInfo, Pairing } from "../../../shared/ipc";
import { errorText } from "../../error-text";
import { Rich, useT } from "../../i18n";
import { api } from "../../ui";

function Steps({ folder }: { folder: string }) {
  const { t } = useT();
  return (
    <div className="sk-guide" data-testid="install-guide">
      <b>{t("ext.guide")}</b>
      <ol className="sk-steps">
        <li>
          <Rich text={t("ext.step1")} />
        </li>
        <li>
          <Rich text={t("ext.step2")} />
        </li>
        <li>
          {t("ext.step3")} <code className="sk-path">{folder}</code>
        </li>
      </ol>
    </div>
  );
}

/** Experimental: the folder as an operating-system drag, for browsers that take a dropped folder on their extensions page. */
function DragTile() {
  const { t } = useT();
  return (
    <div className="sk-guide" data-testid="extension-drag">
      <div
        className="sk-drag-tile"
        draggable
        onDragStart={(e) => {
          e.preventDefault(); // the drag is started by the main process, as a real file drag
          void api.startExtensionDrag();
        }}
      >
        <span>{t("ext.drag")}</span>
        <StatusPill tone="neutral">{t("ext.dragTag")}</StatusPill>
      </div>
      <span className="sk-hint">{t("ext.dragHint")}</span>
    </div>
  );
}

interface ViewProps {
  info: ExtensionInfo;
  connected: boolean;
  browser: string | null;
  error: string | null;
  onPick(id: string): void;
  onOpen(): void;
}

/** What the person sees, from the state main reported; nothing here talks to main except the copy, show and drag actions. */
export function InstallView({ info, connected, browser, error, onPick, onOpen }: ViewProps) {
  const { t } = useT();
  const has = info.browsers.length > 0;
  return (
    <div className="sk-install" data-testid="install-extension">
      <StatusPill tone={connected ? "green" : "neutral"} icon={connected ? "circle-check" : undefined}>
        {t(connected ? "ext.status.on" : "ext.status.off")}
      </StatusPill>
      {info.folder === null && <Banner tone="info">{t("ext.none")}</Banner>}
      {info.folder !== null && !has && <Banner tone="info">{t("ext.noBrowsers")}</Banner>}
      {info.folder !== null && (
        <>
          <div className="sk-row-actions">
            {has && <Select label={t("ext.browser")} value={browser ?? ""} onChange={onPick} options={info.browsers.map((b) => ({ value: b.id, label: b.name }))} />}
            {has && (
              <Button variant="primary" iconLeft="external-link" onClick={onOpen}>
                {t("ext.open")}
              </Button>
            )}
            <Button iconLeft="copy" onClick={() => api.copyExtensionPath()}>
              {t("ext.copyPath")}
            </Button>
            <Button iconLeft="folder" onClick={() => api.showExtensionFolder()}>
              {t("ext.showFolder")}
            </Button>
          </div>
          {error && <Banner tone="error">{error}</Banner>}
          <Steps folder={info.folder} />
          <DragTile />
        </>
      )}
    </div>
  );
}

/** The one place the extension is installed from: status, browser, open and copy actions, the three steps and the experimental drag. */
export function InstallExtension({ pairing }: { pairing: Pairing }) {
  const [info, setInfo] = useState<ExtensionInfo | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api.extensionState().then(setInfo), []);
  if (!info) return null;
  const browser = pick ?? info.selected;
  const open = async () => {
    const r = browser ? await api.openExtensionsPage(browser) : null;
    setError(r && !r.ok ? errorText(r.error) : null);
  };
  return <InstallView info={info} connected={!!pairing.lastSeenMs} browser={browser} error={error} onPick={setPick} onOpen={open} />;
}
