import { Banner, Button } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { api } from "../../ui";
import { dictation } from "../dictation";

/** The notices above the list: a file from a newer Speak Kit, a file that could not be read, and recordings the Recycle Bin would not take. */
export function Notices({ s }: { s: DictationStatus }) {
  return (
    <>
      {s.historyStatus === "newer" ? (
        <Banner tone="warning" title="This history was saved by a newer Speak Kit" action={<Button onClick={() => void api.updateAction("check")}>Check for updates</Button>}>
          It is left unchanged and a copy was made next to it. Nothing is saved to it until you update, so what you dictate now is not kept after you quit.
        </Banner>
      ) : null}
      {s.historyStatus === "unreadable" ? (
        <Banner tone="warning" title="The history file could not be read">
          {s.historyCopy ? `A copy was kept as ${s.historyCopy} next to it. ` : ""}The history starts empty, and what you dictate from now on replaces the unreadable file.
        </Banner>
      ) : null}
      {s.keptRecordings > 0 ? (
        <Banner tone="warning" title="A recording could not be moved to the Recycle Bin" action={<Button onClick={() => void dictation.historyDismissNotice()}>Dismiss</Button>}>
          {s.keptRecordings === 1 ? "The file is" : `${s.keptRecordings} files are`} still in Speak Kit&apos;s data folder. The entry is gone; the recording was kept, not deleted.
        </Banner>
      ) : null}
    </>
  );
}
