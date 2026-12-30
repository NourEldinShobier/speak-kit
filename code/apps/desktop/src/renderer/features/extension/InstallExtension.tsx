import { useEffect, useState } from "react";
import { Banner } from "@speakkit/ui";
import type { ExtensionInfo, Pairing } from "../../../shared/ipc";
import { errorText } from "../../../shared/error-text";
import { useT } from "../../i18n";
import { api } from "../../ui";
import "../../../shared/i18n/packs/settings";
import { BrowserRows } from "./BrowserRows";
import { Connected } from "./Connected";
import { InstallSteps } from "./InstallSteps";

interface ViewProps {
  info: ExtensionInfo;
  connected: boolean;
  browser: string | null;
  error: string | null;
  onPick(id: string): void;
  onOpen(): void;
  /** the one button of a browser row that needs a click: open that browser's extensions page */
  onOpenBrowser(id: string): void;
  onCopy(): void;
  onShow(): void;
  /** Inline success text, e.g. "Path copied". */
  note?: string | null;
  /** time of the extension's last call, shown once connected */
  lastSeen?: string | undefined;
}

function Notices({ info, has }: { info: ExtensionInfo; has: boolean }) {
  const { t } = useT();
  if (!info.ready) return <Banner tone="info">{t("ext.preparing")}</Banner>;
  if (info.folder === null) return <Banner tone={info.failed ? "error" : "info"}>{t(info.failed ? "ext.missing" : "ext.none")}</Banner>;
  if (info.stale) return <Banner tone="warning">{t("ext.stale")}</Banner>;
  return has ? null : <Banner tone="info">{t("ext.noBrowsers")}</Banner>;
}

/** What the person sees, from the state main reported; nothing here talks to main except the drag. */
export function InstallView({ info, connected, browser, error, onPick, onOpen, onOpenBrowser, onCopy, onShow, note, lastSeen }: ViewProps) {
  const has = info.browsers.length > 0;
  const steps = info.folder !== null && <InstallSteps info={info} browser={browser} onPick={onPick} onOpen={onOpen} onCopy={onCopy} onShow={onShow} />;
  return (
    <div className="sk-install" data-testid="install-extension">
      <Notices info={info} has={has} />
      {connected ? (
        <Connected info={info} lastSeen={lastSeen} onPick={onPick} onOpenBrowser={onOpenBrowser} steps={steps} />
      ) : (
        <>
          <BrowserRows info={info} onOpen={onOpenBrowser} />
          {steps}
        </>
      )}
      {note && (
        <p className="sk-note" role="status">
          {note}
        </p>
      )}
      {error && <Banner tone="error">{error}</Banner>}
    </div>
  );
}

/** The state of the extension as main reports it, refreshed every few seconds while mounted: the installer waits for the copy, the rows follow the updates. */
export function useExtensionInfo(): ExtensionInfo | null {
  const [info, setInfo] = useState<ExtensionInfo | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = () =>
      void api.extensionState().then((i) => {
        if (!live) return;
        setInfo(i);
        timer = setTimeout(poll, i.ready ? 5000 : 400); // 400 ms while main is still copying the extension
      });
    poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  return info;
}

/** The browser rows alone, for screens that only show the state (setup once the extension is connected). */
export function ExtensionStatus() {
  const info = useExtensionInfo();
  return info && <BrowserRows info={info} onOpen={(id) => void api.openExtensionsPage(id)} />;
}

/** The one place the extension is installed from: browser, open and copy actions, the three steps and the experimental drag. */
export function InstallExtension({ pairing }: { pairing: Pairing }) {
  const info = useExtensionInfo();
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { t, locale } = useT();
  const [note, setNote] = useState<string | null>(null);
  if (!info) return null;
  const act = (run: () => Promise<{ ok: boolean }>, ok: string | null) => async () => {
    const r = await run();
    setError(r.ok ? null : t("ext.missing"));
    setNote(r.ok ? ok : null);
  };
  const browser = pick ?? info.selected;
  const openBrowser = async (id: string | null) => {
    const r = id ? await api.openExtensionsPage(id) : null;
    setError(r && !r.ok ? errorText(r.error) : null);
  };
  return (
    <InstallView
      info={info}
      connected={!!pairing.lastSeenMs}
      browser={browser}
      error={error}
      onPick={setPick}
      onOpen={() => void openBrowser(browser)}
      onOpenBrowser={(id) => void openBrowser(id)}
      onCopy={act(() => api.copyExtensionPath(), t("ext.copied"))}
      onShow={act(() => api.showExtensionFolder(), null)}
      note={note}
      lastSeen={pairing.lastSeenMs ? new Date(pairing.lastSeenMs).toLocaleTimeString(locale) : undefined}
    />
  );
}
