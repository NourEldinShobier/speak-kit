import { useState, type ReactNode } from "react";
import { Button, Select } from "@speakkit/ui";
import type { ExtensionInfo } from "../../../shared/ipc";
import { useT } from "../../i18n";
import "../../../shared/i18n/packs/settings";
import "./install.css";
import { Picture } from "./Pictures";

interface Props {
  info: ExtensionInfo;
  browser: string | null;
  onPick(id: string): void;
  onOpen(): void;
  onCopy(): void;
  onShow(): void;
}

/** The address of the extensions page, as the person types it. Other Chromium builds answer to chrome://. */
export const extensionsAddress = (id: string | null) => `${id && ["edge", "brave", "vivaldi", "opera", "comet"].includes(id) ? id : "chrome"}://extensions`;

function Card({ n, address, title, body, children }: { n: 1 | 2 | 3; address: string; title: string; body: string; children?: ReactNode }) {
  return (
    <li className="sk-step-card">
      <Picture step={n} address={address} />
      <h3>
        <span aria-hidden="true">{n}</span>
        {title}
      </h3>
      <p>{body}</p>
      <div className="sk-step-card__actions">{children}</div>
    </li>
  );
}

/** The three install steps. Every button works on the real extension folder and the picked browser. */
export function InstallSteps({ info, browser, onPick, onOpen, onCopy, onShow }: Props) {
  const { t } = useT();
  const [path, setPath] = useState(false);
  const [copied, setCopied] = useState(false);
  const has = info.browsers.length > 0;
  const address = extensionsAddress(browser);
  const copyAddress = () =>
    void navigator.clipboard.writeText(address).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <div className="sk-guide" data-testid="install-guide">
      <div className="sk-guide__head">
        <span>{t("s.browser.three")}</span>
        {info.browsers.length > 1 && (
          <div className="sk-guide__pick">
            <span aria-hidden="true">{t("ext.browser")}</span>
            <Select
              label={t("ext.browser")}
              value={browser ?? ""}
              onChange={(id) => {
                setCopied(false);
                onPick(id);
              }}
              options={info.browsers.map((b) => ({ value: b.id, label: b.name }))}
            />
          </div>
        )}
      </div>
      <ol className="sk-step-cards">
        <Card n={1} address={address} title={t("s.browser.c1")} body={t("s.browser.c1b")}>
          {has && (
            <Button variant="primary" size="lg" iconLeft="external-link" disabled={!info.ready} onClick={onOpen}>
              {t("ext.open")}
            </Button>
          )}
          <small>
            {t("s.browser.didnt")}{" "}
            <button type="button" className="sk-link" onClick={copyAddress}>
              {t("s.browser.copyAddr")}
            </button>
            {t("s.browser.didntRest")}
          </small>
          <small role="status">{copied ? t("s.browser.addrCopied") : ""}</small>
        </Card>
        <Card n={2} address={address} title={t("s.browser.c2")} body={t("s.browser.c2b")} />
        <Card n={3} address={address} title={t("s.browser.c3")} body={t("s.browser.c3b")}>
          <Button size="lg" iconLeft="copy" disabled={!info.ready} onClick={onCopy}>
            {t("ext.copyPath")}
          </Button>
          <button
            type="button"
            className="sk-link"
            aria-expanded={path}
            disabled={!info.ready}
            onClick={() => {
              setPath(!path);
              onShow();
            }}
          >
            {t("s.browser.showPath")}
          </button>
          {info.folder && (
            <code className="sk-path" hidden={!path}>
              {info.folder}
            </code>
          )}
        </Card>
      </ol>
      <p className="sk-note">{t("s.browser.auto")}</p>
    </div>
  );
}
