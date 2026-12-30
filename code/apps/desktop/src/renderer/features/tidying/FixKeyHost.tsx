import { useEffect, useState } from "react";
import type { RewriteProviderId } from "../../../shared/dictation/settings";
import "../../../shared/i18n/packs/tidying";
import { api } from "../../ui";
import { ServiceDialog } from "./ServiceDialog";
import "./tidying.css";
import { useProviders } from "./useProviders";

function FixKey({ id, speech, onClose }: { id: RewriteProviderId; speech: boolean; onClose(): void }) {
  const { list, reload } = useProviders();
  return list && <ServiceDialog list={list} reload={reload} start={id} speech={speech} onClose={onClose} />;
}

/** "Fix key" on the failure toast opens the key dialog over whatever page is showing. */
export function FixKeyHost() {
  const [asked, setAsked] = useState<{ id: RewriteProviderId; speech: boolean } | null>(null);
  useEffect(() => api.onUi((e) => e.type === "fix-key" && setAsked({ id: e.provider, speech: !!e.speech })), []);
  return asked && <FixKey id={asked.id} speech={asked.speech} onClose={() => setAsked(null)} />;
}
