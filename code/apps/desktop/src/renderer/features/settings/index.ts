/**
 * The settings pages, the frame around them (notice, row focus) and the accessibility effects the shell mounts.
 */
import { lazy } from "react";

export { GeneralPage } from "./GeneralPage";
export { SettingsFrame } from "./SettingsFrame";
export { Advanced } from "./Advanced";

// These pages are rarely opened: their code and text load on first use.
export const AboutPage = lazy(() => import("./AboutPage").then((m) => ({ default: m.AboutPage })));
export const BrowserPage = lazy(() => import("./BrowserPage").then((m) => ({ default: m.BrowserPage })));
export const ShortcutsPage = lazy(() => import("./ShortcutsPage").then((m) => ({ default: m.ShortcutsPage })));
export const PrivacyPage = lazy(() => import("./PrivacyPage").then((m) => ({ default: m.PrivacyPage })));
export { IconRow } from "./IconRow";
