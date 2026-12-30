import { IconButton } from "@speakkit/ui";
import { useRef, useState } from "react";
import { useT } from "../../i18n";
import { meetings } from "./api";
import { focusLater } from "./focus";

/** Only when nothing else has the focus by then: somebody may already be typing in the notes. */
const pencil = () => (document.activeElement === document.body ? document.querySelector<HTMLElement>(".meet-rec__title .lm-btn") : null);

function TitleInput({ title, end }: { title: string; end(text?: string): void }) {
  const { t } = useT();
  return (
    <div className="meet-rec__title">
      <input
        className="meet-rec__rename"
        aria-label={t("meet.titleLabel")}
        defaultValue={title}
        maxLength={200}
        dir="auto"
        autoFocus
        onFocus={(e) => e.target.select()}
        onBlur={(e) => end(e.target.value)}
        onKeyDown={(e) => {
          // Enter also ends a word in Japanese or Chinese input.
          if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
          e.preventDefault();
          end(e.key === "Enter" ? e.currentTarget.value : undefined);
          focusLater(pencil);
        }}
      />
    </div>
  );
}

/** The title of the running recording, or of a meeting on its page. The pencil turns it into a field in place: Enter or leaving it saves, Esc restores. */
export function RecordingTitle({ id, title, onRenamed }: { id: string; title: string; onRenamed?(): void }) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const closed = useRef(false);

  const end = (text?: string) => {
    // Enter and Esc take the field away, which also blurs it.
    if (closed.current) return;
    closed.current = true;
    setEditing(false);
    const next = text?.trim();
    if (next && next !== title)
      void meetings()
        .rename(id, next)
        .then(() => onRenamed?.());
  };

  if (editing) return <TitleInput title={title} end={end} />;
  return (
    <div className="meet-rec__title">
      <h1 dir="auto" title={title}>
        {title}
      </h1>
      <IconButton
        name="pencil"
        variant="ghost"
        size={28}
        label={t("meet.rename")}
        onClick={() => {
          closed.current = false;
          setEditing(true);
        }}
      />
    </div>
  );
}
