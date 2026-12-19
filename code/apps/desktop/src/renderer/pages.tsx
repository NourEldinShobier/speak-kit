import { createContext, useContext } from "react";
import { StatusPill } from "@speakkit/ui";
import type { AppState } from "../shared/ipc";
import { engineView } from "../shared/engine-view";
import { usePreview } from "./ui";

export const PreviewCtx = createContext<ReturnType<typeof usePreview> | null>(null);
export const usePlayer = () => useContext(PreviewCtx)!;

export const EngineBadge = ({ s }: { s: AppState }) => {
  const v = engineView(s.health, s.serverError);
  return (
    <StatusPill tone={v.tone} icon={v.spinner ? "loader-2" : undefined}>
      {v.label}
      {v.hint ? ` · ${v.hint}` : ""}
    </StatusPill>
  );
};
