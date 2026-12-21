import { useEffect, useState } from "react";
import { Banner, Button, Select, StatusPill } from "@speakkit/ui";
import type { ExtensionInfo, Pairing } from "../../../shared/ipc";
import { errorText } from "../../../shared/error-text";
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
  onCopy(): void;
  onShow(): void;
  /** Inline success text, e.g. "Path copied". */
  note?: string | null;
}

function Notices({ info, has }: { info: ExtensionInfo; has: boolean }) {
  const { t } = useT();
  if (!info.ready) return <Banner tone="info">{t("ext.preparing")}</Banner>;
  if (info.folder === null) return <Banner tone={info.failed ? "error" : "info"}>{t(info.failed ? "ext.missing" : "ext.none")}</Banner>;
  return has ? null : <Banner tone="info">{t("ext.noBrowsers")}</Banner>;
}

/** What the person sees, from the state main reported; nothing here talks to main except the drag. */
export function InstallView({ info, connected, browser, error, onPick, onOpen, onCopy, onShow, note }: ViewProps) {
  const { t } = useT();
  const has = info.browsers.length > 0;
  return (
    <div className="sk-install" data-testid="install-extension">
      <StatusPill tone={connected ? "green" : "neutral"} icon={connected ? "circle-check" : undefined}>
        {t(connected ? "ext.status.on" : "ext.status.off")}
      </StatusPill>
      <Notices info={info} has={has} />
      {(info.folder !== null || !info.ready) && (
        <>
          <div className="sk-row-actions">
            {has && <Select label={t("ext.browser")} value={browser ?? ""} onChange={onPick} options={info.browsers.map((b) => ({ value: b.id, label: b.name }))} />}
            {has && (
              <Button variant="primary" iconLeft="external-link" onClick={onOpen} disabled={!info.ready}>
                {t("ext.open")}
              </Button>
            )}
            <Button iconLeft="copy" onClick={onCopy} disabled={!info.ready}>
              {t("ext.copyPath")}
            </Button>
            <Button iconLeft="folder" onClick={onShow} disabled={!info.ready}>
              {t("ext.showFolder")}
            </Button>
          </div>
          {error && <Banner tone="error">{error}</Banner>}
          {note && !error && <Banner tone="info">{note}</Banner>}
          {info.folder !== null && <Steps folder={info.folder} />}
          {info.folder !== null && <DragTile />}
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
  const { t } = useT();
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const poll = () =>
      void api.extensionState().then((i) => {
        if (!live) return;
        setInfo(i);
        if (!i.ready) setTimeout(poll, 400); // main is still copying the extension
      });
    poll();
    return () => void (live = false);
  }, []);
  if (!info) return null;
  const act = (run: () => Promise<{ ok: boolean }>, ok: string | null) => async () => {
    const r = await run();
    setError(r.ok ? null : t("ext.missing"));
    setNote(r.ok ? ok : null);
  };
  const browser = pick ?? info.selected;
  const open = async () => {
    const r = browser ? await api.openExtensionsPage(browser) : null;
    setError(r && !r.ok ? errorText(r.error) : null);
  };
  return <InstallView info={info} connected={!!pairing.lastSeenMs} browser={browser} error={error} onPick={setPick} onOpen={open} onCopy={act(() => api.copyExtensionPath(), t("ext.copied"))} onShow={act(() => api.showExtensionFolder(), null)} note={note} />;
}
