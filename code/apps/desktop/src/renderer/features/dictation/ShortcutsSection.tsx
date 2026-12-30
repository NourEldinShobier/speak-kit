import { useState } from "react";
import { Banner, Button, Modal, Select, SettingRow, SettingsSection } from "@speakkit/ui";
import type { DictationStatus } from "../../../shared/dictation/contract";
import { hotkeyText, logiCid } from "../../../shared/dictation/keys";
import { Advanced } from "../settings";
import type { DictationPatch } from "../../../shared/dictation/settings";
import { patchDictation } from "./api";
import { at } from "../../../shared/i18n";
import { HotkeyRecorder } from "./HotkeyRecorder";
import { SecondLanguageRow } from "./SecondLanguageRow";
import "../../dictation.css";
import { MODE_OPTIONS, MOUSE_MODE_OPTIONS, resetNoticeText, shortcutLead } from "./shortcuts-model";

const patch = (p: DictationPatch) => patchDictation(p);

function AdvancedKeysDialog({ ask, close }: { ask: { hotkey: string; resolve(ok: boolean): void } | null; close(ok: boolean): void }) {
  return (
    <Modal
      open={ask !== null}
      onClose={() => close(false)}
      title={at("sct.advTitle")}
      width={440}
      footer={
        <>
          <Button onClick={() => close(false)}>{at("vp.cancel")}</Button>
          <Button variant="primary" onClick={() => close(true)}>
            {at("sct.use", { keys: ask ? hotkeyText(ask.hotkey) : "" })}
          </Button>
        </>
      }
    >
      <p className="sk-modal-text" style={{ margin: 0 }}>
        {at("sct.advBody")}
      </p>
    </Modal>
  );
}

/** The warning a recorder shows before it saves a key that other programs or screen readers use. */
export function useAdvancedConfirm() {
  const [ask, setAsk] = useState<{ hotkey: string; resolve(ok: boolean): void } | null>(null);
  const confirm = (hotkey: string) => new Promise<boolean>((resolve) => setAsk({ hotkey, resolve }));
  const close = (ok: boolean) => (ask?.resolve(ok), setAsk(null));
  return { confirm, dialog: <AdvancedKeysDialog ask={ask} close={close} /> };
}

const cancelHint = (key: string) => at(key === "Escape" ? "sct.cancelEsc" : "sct.cancelOther");

/** The key that cancels a recording that is running; Escape by default. */
function CancelKeyRow({ s }: { s: DictationStatus }) {
  const c = s.settings;
  return (
    <SettingRow
      className="lm-row--control"
      label={at("x.cancelKey")}
      description={cancelHint(c.cancelKey)}
      control={<HotkeyRecorder slot="cancel" label={at("x.cancelKey")} value={c.cancelKey} restore="Escape" status={s} save={(cancelKey) => patch({ cancelKey })} />}
    />
  );
}

function Primary({ s, confirm }: { s: DictationStatus; confirm: (hotkey: string) => Promise<boolean> }) {
  const c = s.settings;
  return (
    <SettingsSection title={at("x.dictShortcut")} description={shortcutLead[c.mode]}>
      <SettingRow
        className="lm-row--control"
        label={at("x.dictShortcut")}
        description={at("sct.startStop")}
        control={
          <HotkeyRecorder slot="dictation" label={at("x.dictShortcut")} value={c.hotkey} restore="ControlRight" status={s} save={(hotkey) => patch({ hotkey })} confirmAdvanced={confirm} mouse />
        }
      />
      <SettingRow
        className="lm-row--control"
        label={at("sct.mode")}
        description={at("sct.modeSub")}
        control={<Select label={at("sct.mode")} value={c.mode} onChange={(m) => void patch({ mode: m as typeof c.mode })} options={MODE_OPTIONS} />}
      />
      {logiCid(c.hotkey) !== undefined && (
        <SettingRow
          className="lm-row--control"
          label={at("sct.mouseMode")}
          description={at(c.mouseMode === "hold" ? "sct.mouseHoldSub" : "sct.mouseToggleSub")}
          control={<Select label={at("sct.mouseMode")} value={c.mouseMode} onChange={(m) => void patch({ mouseMode: m as typeof c.mouseMode })} options={MOUSE_MODE_OPTIONS} />}
        />
      )}
      {(c.mode === "toggle" || c.mode === "tap-or-hold") && <CancelKeyRow s={s} />}
    </SettingsSection>
  );
}

function Others({ s, confirm }: { s: DictationStatus; confirm: (hotkey: string) => Promise<boolean> }) {
  const c = s.settings;
  return (
    <SettingsSection title={at("sct.others")}>
      <SettingRow
        className="lm-row--control"
        label={at("x.pasteLast")}
        description={at("sct.pasteSub")}
        control={
          <HotkeyRecorder
            slot="pasteLast"
            label={at("x.pasteLast")}
            value={c.pasteLastHotkey}
            restore="ControlLeft+AltLeft+KeyV"
            status={s}
            save={(pasteLastHotkey) => patch({ pasteLastHotkey })}
            confirmAdvanced={confirm}
            mouse
          />
        }
      />
    </SettingsSection>
  );
}

/** The shortcut that learns a fix made in another app; the History Fix dialog does the same without a shortcut. */
function Learn({ s, confirm }: { s: DictationStatus; confirm: (hotkey: string) => Promise<boolean> }) {
  return (
    <div className="lm-card">
      <SettingRow
        className="lm-row--control"
        label={at("sct.slot.learn")}
        description={at("sct.learnSub")}
        control={
          <HotkeyRecorder
            slot="learn"
            label={at("sct.slot.learn")}
            value={s.settings.learnHotkey}
            restore=""
            status={s}
            save={(learnHotkey) => patch({ learnHotkey })}
            confirmAdvanced={confirm}
            mouse
          />
        }
      />
    </div>
  );
}

/** The dictation keys as rows of Settings > Shortcuts; they edit the same values as the Dictation page. */
export function DictationKeyRows({ s }: { s: DictationStatus }) {
  const [ask, setAsk] = useState<{ hotkey: string; resolve(ok: boolean): void } | null>(null);
  const confirm = (hotkey: string) => new Promise<boolean>((resolve) => setAsk({ hotkey, resolve }));
  const c = s.settings;
  return (
    <>
      <SettingRow
        className="lm-row--control"
        label={at("dp.title")}
        description={shortcutLead[c.mode]}
        control={
          <HotkeyRecorder slot="dictation" label={at("x.dictShortcut")} value={c.hotkey} restore="ControlRight" status={s} save={(hotkey) => patch({ hotkey })} confirmAdvanced={confirm} mouse />
        }
      />
      <SettingRow
        className="lm-row--control"
        label={at("x.pasteAgain")}
        description={at("x.pasteAgainSub")}
        control={
          <HotkeyRecorder
            slot="pasteLast"
            label={at("x.pasteLast")}
            value={c.pasteLastHotkey}
            restore="ControlLeft+AltLeft+KeyV"
            status={s}
            save={(pasteLastHotkey) => patch({ pasteLastHotkey })}
            confirmAdvanced={confirm}
            mouse
          />
        }
      />
      <SecondLanguageRow s={s} confirm={confirm} />
      <SettingRow
        className="lm-row--control"
        label={at("x.cancelKey")}
        description={at("x.cancelSub")}
        control={<HotkeyRecorder slot="cancel" label={at("x.cancelKey")} value={c.cancelKey} restore="Escape" status={s} save={(cancelKey) => patch({ cancelKey })} />}
      />
      <AdvancedKeysDialog ask={ask} close={(ok) => (ask?.resolve(ok), setAsk(null))} />
    </>
  );
}

/** Dictation shortcut, mode, cancel key and the other shortcuts. */
export function ShortcutsSections({ s }: { s: DictationStatus }) {
  const { confirm, dialog } = useAdvancedConfirm();
  const notice = s.settings.resetNotice;
  return (
    <>
      {notice && (
        <Banner tone="warning" title={at("sct.resetTitle")} action={<Button onClick={() => void patch({})}>{at("dp.dismiss")}</Button>}>
          {resetNoticeText[notice]}
        </Banner>
      )}
      {!s.supported && (
        <Banner tone="info" title={at("sct.naTitle")}>
          {at("sct.naBody")}
        </Banner>
      )}
      <Primary s={s} confirm={confirm} />
      {dialog}
      <Others s={s} confirm={confirm} />
      <Advanced page="dictation" subtitle={at("sct.learnElsewhere")} count={1}>
        <Learn s={s} confirm={confirm} />
      </Advanced>
    </>
  );
}
