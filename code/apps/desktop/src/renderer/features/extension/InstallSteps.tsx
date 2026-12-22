import { useState, type ReactNode } from "react";
import { Button, Select } from "@speakkit/ui";
import type { ExtensionInfo } from "../../../shared/ipc";
import { useT } from "../../i18n";
import "../../../shared/i18n/packs/settings";
import "./install.css";

interface Props {
  info: ExtensionInfo;
  browser: string | null;
  onPick(id: string): void;
  onOpen(): void;
  onCopy(): void;
  onShow(): void;
}

function Card({ n, title, body, children }: { n: number; title: string; body: string; children?: ReactNode }) {
  return (
    <li className="sk-step-card">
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
  const has = info.browsers.length > 0;
  return (
    <div className="sk-guide" data-testid="install-guide">
      <div className="sk-guide__head">
        <span>{t("s.browser.three")}</span>
        {has && info.browsers.length > 1 && <Select label={t("ext.browser")} value={browser ?? ""} onChange={onPick} options={info.browsers.map((b) => ({ value: b.id, label: b.name }))} />}
      </div>
      <ol className="sk-step-cards">
        <Card n={1} title={t("s.browser.c1")} body={t("s.browser.c1b")}>
          {has && (
            <Button variant="primary" disabled={!info.ready} onClick={onOpen}>
              {t("ext.open")}
            </Button>
          )}
          <small>{t("s.browser.didnt")}</small>
        </Card>
        <Card n={2} title={t("s.browser.c2")} body={t("s.browser.c2b")} />
        <Card n={3} title={t("s.browser.c3")} body={t("s.browser.c3b")}>
          <Button disabled={!info.ready} onClick={onCopy}>
            {t("ext.copyPath")}
          </Button>
          <Button aria-expanded={path} disabled={!info.ready} onClick={() => { setPath(!path); onShow(); }}>
            {t("s.browser.showPath")}
          </Button>
          {info.folder && <code className="sk-path" hidden={!path}>{info.folder}</code>}
        </Card>
      </ol>
      <p className="sk-note">{t("s.browser.auto")}</p>
    </div>
  );
}
