import { useEffect, type Dispatch } from "react";
import { Banner, Button, DropdownMenu, DropdownMenuItem } from "@speakkit/ui";
import { useT } from "../../i18n";
import { RecordMeetingButton } from "../meetings";
import type { LibraryAction } from "./page-model";

function AddMenu({ dispatch, pickFiles }: { dispatch: Dispatch<LibraryAction>; pickFiles(): void }) {
  const { t } = useT();
  return (
    <DropdownMenu
      className="lib-addmenu"
      trigger={
        <Button variant="primary" iconLeft="plus">
          {t("lib.add")}
        </Button>
      }
    >
      <DropdownMenuItem icon="file-import" shortcut="Ctrl O" onSelect={pickFiles}>
        {t("lib.chooseFiles")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="clipboard" shortcut="Ctrl N" onSelect={() => dispatch({ type: "dialog", dialog: { kind: "paste" } })}>
        {t("lib.pasteText")}
      </DropdownMenuItem>
      <DropdownMenuItem icon="world" onSelect={() => dispatch({ type: "dialog", dialog: { kind: "url" } })}>
        {t("lib.fromUrl")}
      </DropdownMenuItem>
    </DropdownMenu>
  );
}

interface HeadProps {
  /** Readings and meetings; null while loading. */
  count: number | null;
  dispatch: Dispatch<LibraryAction>;
  pickFiles(): void;
  onDownloadModel(): void;
}

export function LibraryHead({ count, dispatch, pickFiles, onDownloadModel }: HeadProps) {
  const { t } = useT();
  useEffect(() => {
    const onPress = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || !["KeyO", "KeyN"].includes(e.code)) return;
      e.preventDefault();
      if (e.code === "KeyO") pickFiles();
      else dispatch({ type: "dialog", dialog: { kind: "paste" } });
    };
    window.addEventListener("keydown", onPress);
    return () => window.removeEventListener("keydown", onPress);
  }, [dispatch, pickFiles]);
  return (
    <header className="lib-head">
      <div>
        <h1>{t("lib.title")}</h1>
        <p>{count === null ? " " : t("lib.items", { n: count })}</p>
      </div>
      <div className="lib-head__actions">
        {window.speakkitMeetings ? <RecordMeetingButton onDownloadModel={onDownloadModel} /> : null}
        <AddMenu dispatch={dispatch} pickFiles={pickFiles} />
      </div>
    </header>
  );
}

/** The warning banner for files that could not be added. */
export function ProblemsBanner({ problems, dispatch }: { problems: string[]; dispatch: Dispatch<LibraryAction> }) {
  const { t } = useT();
  if (problems.length === 0) return null;
  return (
    <Banner
      tone="warning"
      title={t("lib.problemsTitle")}
      action={
        <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "problems", problems: [] })}>
          {t("lib.dismiss")}
        </Button>
      }
    >
      {problems.map((p) => (
        <div key={p}>{p}</div>
      ))}
    </Banner>
  );
}
