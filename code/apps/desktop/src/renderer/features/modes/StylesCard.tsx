import { useState } from "react";
import {
  MAX_STYLE_LINE,
  MAX_STYLE_NAME,
  MAX_STYLE_PROMPT,
  saveStyle,
  styleDraftError,
  type CustomStyle,
  type StyleDraft,
  type StyleError,
} from "@speakkit/dictation";
import { Button, Checkbox, Modal, TextInput } from "@speakkit/ui";
import { patchDictation } from "../dictation-bridge";
import { wordCount } from "./model";

const HINT = "Say what to change and what to keep. The app always adds: keep meaning, language, numbers; never answer the text; reply with the text only.";

/** Only a limit that was passed is shown as an error: an empty field just keeps Save off. */
const LIMITS: Partial<Record<StyleError, string>> = {
  "name-too-long": `Names can be up to ${MAX_STYLE_NAME} characters.`,
  "line-too-long": `The description can be up to ${MAX_STYLE_LINE} characters.`,
  "prompt-too-long": `The instruction can be up to ${MAX_STYLE_PROMPT} characters.`,
};

const draftOf = (s?: CustomStyle): StyleDraft => ({ name: s?.name ?? "", line: s?.line ?? "", prompt: s?.prompt ?? "", keepsLists: s?.keepsLists ?? false });

function StyleFields({ draft, error, set }: { draft: StyleDraft; error: ReturnType<typeof styleDraftError>; set(change: Partial<StyleDraft>): void }) {
  return (
    <>
      <TextInput
        label="Name"
        placeholder="Support reply"
        value={draft.name}
        onChange={(e) => set({ name: e.target.value })}
        error={error === "name-too-long" ? LIMITS[error] : undefined}
        data-autofocus=""
        autoComplete="off"
      />
      <TextInput
        label="Short description (optional)"
        placeholder="For customer emails"
        value={draft.line}
        onChange={(e) => set({ line: e.target.value })}
        error={error === "line-too-long" ? LIMITS[error] : undefined}
        autoComplete="off"
      />
      <label className="lm-field__label" htmlFor="style-prompt">
        Instruction
      </label>
      <textarea id="style-prompt" className="sk-area modes-style-area" rows={6} value={draft.prompt} onChange={(e) => set({ prompt: e.target.value })} />
      <p className="vocab-note">
        {wordCount(draft.prompt)} words. {error === "prompt-too-long" ? LIMITS[error] : HINT}
      </p>
      <Checkbox label="Keeps lists and line breaks" checked={draft.keepsLists} onChange={(e) => set({ keepsLists: e.target.checked })} />
    </>
  );
}

export function StyleDialog({ editing, styles, onClose }: { editing: CustomStyle | undefined; styles: readonly CustomStyle[]; onClose(): void }) {
  const [draft, setDraft] = useState(() => draftOf(editing));
  const next = saveStyle(styles, draft, editing?.id);
  const error = styleDraftError(draft);
  const set = (change: Partial<StyleDraft>) => setDraft({ ...draft, ...change });
  const submit = () => {
    if (!next) return;
    void patchDictation({ styles: next });
    onClose();
  };
  const footer = (
    <>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!next} onClick={submit}>
        Save style
      </Button>
    </>
  );
  return (
    <Modal open onClose={onClose} title={editing ? `Edit ${editing.name}` : "Add a style"} width={480} footer={footer}>
      <form
        className="vocab-form modes-style-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <StyleFields draft={draft} error={error} set={set} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
