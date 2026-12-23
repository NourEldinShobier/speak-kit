import { Banner, Button } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { at } from "../../../shared/i18n";
import "../../../shared/i18n/packs/dictpages";
import { api } from "../../ui";
import { dictation } from "../dictation";

/** The notices above the list: a file from a newer Speak Kit, a file that could not be read, and recordings the Recycle Bin would not take. */
export function Notices({ s }: { s: DictationStatus }) {
  return (
    <>
      {s.historyStatus === "newer" ? (
        <Banner tone="warning" title={at("rp.newerTitle")} action={<Button onClick={() => void api.updateAction("check")}>{at("rp.checkUpdates")}</Button>}>
          {at("rp.newerBody")}
        </Banner>
      ) : null}
      {s.historyStatus === "unreadable" ? (
        <Banner tone="warning" title={at("rp.unreadableTitle")}>
          {s.historyCopy ? `${at("rp.copyKept", { name: s.historyCopy })} ` : ""}
          {at("rp.unreadableBody")}
        </Banner>
      ) : null}
      {s.keptRecordings > 0 ? (
        <Banner tone="warning" title={at("rp.binTitle")} action={<Button onClick={() => void dictation.historyDismissNotice()}>{at("dp.dismiss")}</Button>}>
          {at("rp.binBody", { n: s.keptRecordings })}
        </Banner>
      ) : null}
    </>
  );
}
