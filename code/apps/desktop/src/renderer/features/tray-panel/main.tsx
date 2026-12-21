import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "@speakkit/ui";
import "@speakkit/ui/styles.css";
import type { TrayPanelAction, TrayPanelPayload } from "../../../shared/tray-panel";
import { directionOf, resolveLocale } from "../../../shared/i18n";
import { LocaleProvider } from "../../i18n";
import { installLogForwarding, reportBoundary } from "../../log-forward";
import { TrayPanel } from "./TrayPanel";
import "./tray-panel.css";

installLogForwarding();

declare global {
  interface Window {
    speakkitTray: { onView(cb: (p: TrayPanelPayload) => void): () => void; action(a: TrayPanelAction): void; size(height: number): void };
  }
}

function Root() {
  const [p, setP] = useState<TrayPanelPayload | null>(null);
  useEffect(() => window.speakkitTray.onView(setP), []);
  useEffect(() => {
    if (p) document.documentElement.dir = directionOf(resolveLocale(p.language, navigator.languages));
  }, [p]);
  useEffect(() => {
    const card = document.querySelector(".tp");
    if (!card) return;
    const report = () => window.speakkitTray.size(Math.ceil(card.getBoundingClientRect().height));
    const ro = new ResizeObserver(report); // the window follows the card: text wraps differently per language and key name
    ro.observe(card);
    report();
    return () => ro.disconnect();
  }, [p]);
  if (!p) return null;
  return (
    <LocaleProvider choice={p.language}>
      <TrayPanel view={p.view} act={window.speakkitTray.action} />
    </LocaleProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary onError={reportBoundary}>
    <Root />
  </ErrorBoundary>,
);
