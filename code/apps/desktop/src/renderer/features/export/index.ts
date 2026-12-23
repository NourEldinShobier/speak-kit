/**
 * Export audio: the dialog (options, file exists, rendering, done) and the sidebar pill for jobs running in the background.
 * Does not start jobs itself: the dialog calls the export API in main and follows the job through the app state.
 */

import { lazy } from "react";

export { ExportPill } from "./ExportPill";
export type { ExportOpen } from "./model";

// The dialog is rarely opened: its code loads on first use.
export const ExportDialog = lazy(() => import("./ExportDialog").then((m) => ({ default: m.ExportDialog })));
