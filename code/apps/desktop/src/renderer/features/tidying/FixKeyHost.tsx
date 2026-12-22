import { useEffect, useState } from "react";
import type { RewriteProviderId } from "../../../shared/dictation/settings";
import "../../../shared/i18n/packs/tidying";
import { api } from "../../ui";
import { ServiceDialog } from "./ServiceDialog";
import "./tidying.css";
import { useProviders } from "./useProviders";

function FixKey({ id, onClose }: { id: RewriteProviderId; onClose(): void }) {
  const { list, reload } = useProviders();
  return list && <ServiceDialog list={list} reload={reload} start={id} onClose={onClose} />;
}

/** "Fix key" on the failure toast opens the key dialog over whatever page is showing. */
export function FixKeyHost() {
  const [id, setId] = useState<RewriteProviderId | null>(null);
  useEffect(() => api.onUi((e) => e.type === "fix-key" && setId(e.provider)), []);
  return id && <FixKey id={id} onClose={() => setId(null)} />;
}
