import { useState, type ReactNode } from "react";
import { Button, Icon } from "@speakkit/ui";
import type { ExtensionInfo } from "../../../shared/ipc";
import { useT } from "../../i18n";
import "./install.css";
import { BrowserRows } from "./BrowserRows";
import { PinPicture } from "./Pictures";

interface Props {
  info: ExtensionInfo;
  lastSeen?: string | undefined;
  onPick(id: string): void;
  onOpenBrowser(id: string): void;
  /** the three install cards, shown on request */
  steps: ReactNode;
}

/** The page once an extension has called: how to pin it, the other browsers, and the steps on request. */
export function Connected({ info, lastSeen, onPick, onOpenBrowser, steps }: Props) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const live = info.statuses?.find((r) => r.state === "up-to-date" || r.state === "updating");
  const name = info.browsers.find((b) => b.id === live?.id)?.name;
  return (
    <>
      <div className="sk-conn">
        <div className="sk-conn__row">
          <span className="sk-conn__tile">
            <Icon name="circle-check" size={18} />
          </span>
          <div className="sk-conn__text">
            <strong>{name ? t("s.browser.isConnected", { name }) : t("s.browser.yourConnected")}</strong>
            <span>{t("s.browser.pinHint")}</span>
            {lastSeen && <small>{t("s.browser.lastCall", { time: lastSeen })}</small>}
          </div>
        </div>
        <div className="sk-conn__pic">
          <PinPicture />
        </div>
      </div>
      <BrowserRows
        info={info}
        onOpen={onOpenBrowser}
        skip={name ? live?.id : undefined}
        onSetUp={(id) => {
          onPick(id);
          setOpen(true);
        }}
      />
      {steps && (
        <>
          <div>
            <Button aria-expanded={open} onClick={() => setOpen(!open)}>
              {t("s.browser.showSteps")}
            </Button>
          </div>
          {open && steps}
        </>
      )}
    </>
  );
}
