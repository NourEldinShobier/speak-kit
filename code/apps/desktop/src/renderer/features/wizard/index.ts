/** The first-run setup window, and the screen shown while the app state loads. */
import { lazy } from "react";

export { StartupState } from "./StartupState";

// Setup runs once: its code loads on first use.
export const Wizard = lazy(() => import("./Wizard").then((m) => ({ default: m.Wizard })));
