import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "@speakkit/ui";
import "@speakkit/ui/styles.css";
import "./shell.css";
import "./pages.css";
import "./overlays.css";
import "./setup.css";
import "./features/about/about.css";
import "./system.css";
import { App } from "./App";
import { installLogForwarding, reportBoundary } from "./log-forward";

installLogForwarding();
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary onError={reportBoundary}>
    <App />
  </ErrorBoundary>,
);
