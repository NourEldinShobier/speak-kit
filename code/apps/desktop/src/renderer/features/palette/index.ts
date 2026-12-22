/**
 * The command palette: the overlay, the list of commands with its filter, and the runner for a chosen command.
 */
import { lazy } from "react";

// The overlay loads on first open, which keeps it out of the start-up bundle.
export const Palette = lazy(() => import("./Palette").then((m) => ({ default: m.Palette })));
export { runCommand } from "./commands";
