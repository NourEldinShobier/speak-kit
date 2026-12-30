import { useEffect, useRef, useState } from "react";
import { api } from "../../ui";
import { Button, Icon, IconButton, Modal, onArrowKeys } from "@speakkit/ui";
import type { RewriteProviderList } from "../../../shared/dictation/contract";
import type { RewriteProviderId } from "../../../shared/dictation/settings";
import { useT } from "../../i18n";
import { dictation, patchDictation, useDictation } from "../dictation-bridge";
import { KeyField } from "./KeyField";
import { hasKey, needsKey, SERVICE_NAMES, startService, turnOn, turnOnSpeech } from "./model";
import { RemoveDialog } from "./RemoveDialog";
import { TryIt } from "./TryIt";
import { useKeyCheck } from "./useKeyCheck";

function Tiles({ list, id, onPick }: { list: RewriteProviderList; id: RewriteProviderId; onPick(id: RewriteProviderId): void }) {
  const { t } = useT();
  return (
    <div className="tdy-tiles" role="radiogroup" aria-label={t("tidy.service")}>
      {list.providers.map((p) => (
        <button key={p.id} type="button" role="radio" aria-checked={p.id === id} className="tdy-tile" onClick={() => onPick(p.id)}>
          {p.name}
          {p.id === id && <Icon name="check" size={16} />}
        </button>
      ))}
    </div>
  );
}

function consentKey(speech: boolean, local: boolean) {
  if (speech) return "tidy.speechConsent";
  return local ? "tidy.consent" : "tidy.consentOnline";
}

/** The online service: pick one, paste a key, see it work, turn it on; or look after the saved key. */
export function ServiceDialog({
  list,
  reload,
  onBack,
  onClose,
  start,
  speech = false,
}: {
  list: RewriteProviderList;
  reload(): Promise<void>;
  onBack?(): void;
  onClose(): void;
  start?: RewriteProviderId;
  speech?: boolean;
}) {
  const { t } = useT();
  const status = useDictation();
  const speaks = list.speech ?? "local";
  const current = speech ? speaks : list.writer;
  const [id, setId] = useState(start ?? (speech && speaks !== "local" ? speaks : startService(list)));
  const body = useRef<HTMLDivElement>(null);
  const [removing, setRemoving] = useState(false);
  const saved = hasKey(list, id);
  const { key, setKey, refused, check, setCheck, recheck } = useKeyCheck(id, saved);
  const service = SERVICE_NAMES[id];
  const entry = needsKey(saved, refused);
  const inUse = current === id && !entry;
  const typed = entry ? key.trim() : undefined;
  // Focus goes to the key field, or to "Turn on" once a saved key works.
  useEffect(() => {
    if (!speech) return;
    const turnOn = () => (check === "works" ? body.current?.closest("[role=dialog]")?.querySelector<HTMLElement>("[data-turn-on]") : null);
    const to = entry ? body.current?.querySelector<HTMLElement>(".tdy-field input") : turnOn();
    to?.focus();
  }, [speech, entry, check === "works"]); // eslint-disable-line react-hooks/exhaustive-deps

  const enable = async () => {
    if (speech) {
      const result = await turnOnSpeech(dictation, id, typed);
      if (result !== "works") return setCheck(result);
      await reload();
      return onClose();
    }
    const result = await turnOn(dictation, id, typed);
    if (result !== "works") return setCheck(result);
    // Turning a service on also switches the tidying pass on; without it nothing would be sent or tidied.
    if (status && !status.settings.rewrite.enabled) await patchDictation({ rewrite: { ...status.settings.rewrite, enabled: true } });
    await reload();
    onClose();
  };

  if (removing)
    return (
      <RemoveDialog
        id={id}
        speech={speaks === id}
        tidies={list.writer === id}
        onCancel={() => setRemoving(false)}
        onRemoved={async () => {
          await reload();
          onClose();
        }}
      />
    );

  const footer = !list.canEncrypt ? (
    <Button variant="primary" onClick={onClose}>
      {t("tidy.close")}
    </Button>
  ) : (
    <>
      {saved ? (
        <Button className="tdy-remove" iconLeft="trash" onClick={() => setRemoving(true)}>
          {t("tidy.removeKey")}
        </Button>
      ) : (
        <Button onClick={onClose}>{t("tidy.cancel")}</Button>
      )}
      {inUse ? (
        <Button variant="primary" onClick={onClose}>
          {t("tidy.done")}
        </Button>
      ) : (
        <Button variant="primary" data-turn-on="" disabled={check !== "works"} onClick={() => void enable()}>
          {t("tidy.turnOn")}
        </Button>
      )}
    </>
  );

  return (
    <Modal open onClose={onClose} title={t(speech ? "tidy.speechOnline" : "tidy.online")} className={onBack ? "tdy-dialog tdy-dialog--back" : "tdy-dialog"} footer={footer}>
      {onBack && <IconButton className="tdy-back" name="arrow-left" label={t("tidy.back")} size={24} onClick={onBack} />}
      {list.canEncrypt ? (
        <div className="tdy-body" ref={body}>
          <div onKeyDown={onArrowKeys("[role=radio]", true)}>
            <Tiles list={list} id={id} onPick={setId} />
          </div>
          <KeyField id={id} entry={entry} value={key} check={check} onChange={setKey} onRecheck={recheck} />
          {!speech && check === "works" && !inUse && <TryIt key={`${id}:${typed ?? ""}`} id={id} {...(typed !== undefined && { apiKey: typed })} />}
          <p className="tdy-text">{t(consentKey(speech, speaks === "local"), { service })}</p>
          {speech && (
            <>
              <p className="tdy-quiet">{t(id === "openai" ? "tidy.keepOpenai" : "tidy.keepGroq")}</p>
              <button type="button" className="tdy-link" onClick={() => void api.openExternal(`${id}-data`)}>
                {t("tidy.dataLink", { service })}
                <Icon name="external-link" size={16} />
              </button>
            </>
          )}
          <p className="tdy-quiet">{t("tidy.stored", { service })}</p>
        </div>
      ) : (
        <p className="tdy-warn">
          <Icon name="lock" size={16} />
          {t(speech ? "tidy.speechCannot" : "tidy.cannot")}
        </p>
      )}
    </Modal>
  );
}
