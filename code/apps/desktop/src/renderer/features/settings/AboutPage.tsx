import { useEffect, useRef, useState } from "react";
import { Button, Modal, Select, SettingRow, SettingsSection } from "@speakkit/ui";
import type { AppState } from "../../../shared/ipc";
import type { Config } from "../../../shared/schemas";
import { api, useVisible } from "../../ui";
import { UpdateHero } from "../about";
import { rowAttr } from "./focus";
import { change } from "../../change";
import "../../../shared/i18n/packs/settings";
import { useT } from "../../i18n";

const CHANNEL_LABEL = { stable: "s.about.stable", early: "s.about.early" } as const;

function BackToStable({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useT();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("s.about.backTitle")}
      width={440}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              void change({ updateChannel: "stable" });
            }}
          >
            {t("s.about.switchStable")}
          </Button>
        </>
      }
    >
      <p className="sk-modal-text" style={{ margin: 0 }}>
        {t("s.about.backBody")}
      </p>
    </Modal>
  );
}

const CHANNEL_HINT = { stable: "s.about.hintStable", early: "s.about.hintEarly" } as const;

function Channel({ s }: { s: AppState }) {
  const { t } = useT();
  const [ask, setAsk] = useState(false);
  const channel = s.config.updateChannel;
  const pick = (v: string) => (v === "stable" && channel === "early" ? setAsk(true) : void change({ updateChannel: v as Config["updateChannel"] }));
  return (
    <>
      <SettingRow
        {...rowAttr("about/channel")}
        className="lm-row--control"
        label={t("s.about.channel")}
        description={t(CHANNEL_HINT[channel])}
        control={
          <Select
            label={t("s.about.channel")}
            value={channel}
            onChange={pick}
            options={[
              { value: "stable", label: t(CHANNEL_LABEL.stable) },
              { value: "early", label: t(CHANNEL_LABEL.early) },
            ]}
          />
        }
      />
      <BackToStable open={ask} onClose={() => setAsk(false)} />
    </>
  );
}

function Versions({ s }: { s: AppState }) {
  const { t } = useT();
  return (
    <SettingsSection title={t("s.about.versions")}>
      <SettingRow {...rowAttr("about/version")} label="Speak Kit" control={<span data-testid="about-version">{s.version}</span>} />
      <SettingRow label={t("s.about.engine")} control={<span>Kokoro-82M</span>} />
      <SettingRow label={t("s.about.platform")} control={<span>{s.platform}</span>} />
      <SettingRow label={t("s.about.channelShort")} control={<span data-testid="about-channel">{t(CHANNEL_LABEL[s.config.updateChannel])}</span>} />
    </SettingsSection>
  );
}

/** Check for updates and reporting a problem, in one card. */
function HelpCard({ s }: { s: AppState }) {
  const { t, locale } = useT();
  const u = s.update;
  return (
    <div className="lm-card">
      {u.kind === "idle" && (
        <div {...rowAttr("about/updates")} data-testid="update-section">
          <SettingRow
            className="lm-row--control"
            label={t("update.check")}
            description={u.checkedAtMs ? t("s.about.lastChecked", { when: new Date(u.checkedAtMs).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) }) : t("update.background")}
            control={<Button onClick={() => void api.updateAction("check")}>{t("s.about.checkNow")}</Button>}
          />
        </div>
      )}
      <SettingRow
        className="lm-row--control"
        label={t("s.about.report")}
        description={t("s.about.reportHint")}
        control={
          <Button iconLeft="external-link" onClick={() => api.openExternal("issues")}>
            {t("s.about.openIssue")}
          </Button>
        }
      />
    </div>
  );
}

/** The log tail. It asks main every 3 s while the window is visible and redraws only when the file grew. */
function useLog(): string[] | null {
  const visible = useVisible();
  const [lines, setLines] = useState<string[] | null>(null);
  const size = useRef(0);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    const tick = () =>
      api.diagnosticsLog(size.current).then(
        (r) => {
          if (!live) return;
          size.current = r.size;
          if (r.lines) setLines(r.lines);
        },
        () => live && setLines((l) => l ?? []),
      );
    void tick();
    const t = setInterval(tick, 3000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [visible]);
  return lines;
}

function LogTail() {
  const { t } = useT();
  const log = useLog();
  let text = t("s.about.logLoading");
  if (log !== null) text = log.length ? log.join("\n") : t("s.about.logEmpty");
  return (
    <pre className="sk-report sk-report--log" tabIndex={0} aria-label={t("s.about.logAria")} data-testid="log-view">
      {text}
    </pre>
  );
}

/** The buttons that open the models and log folders. */
function Folders() {
  const { t } = useT();
  return (
    <SettingsSection title={t("s.about.folders")}>
      <SettingRow
        {...rowAttr("about/models-folder")}
        label={t("s.store.folder")}
        control={
          <Button iconLeft="folder" onClick={() => api.openPath("models")}>
            {t("s.about.openModels")}
          </Button>
        }
      />
      <SettingRow
        {...rowAttr("about/log-folder")}
        label={t("s.about.logFolder")}
        description={t("s.about.logFolderHint")}
        control={
          <Button iconLeft="folder" onClick={() => api.openPath("logs")}>
            {t("s.about.openLogs")}
          </Button>
        }
      />
    </SettingsSection>
  );
}

/** A portable copy or a source checkout never updates itself, and the General page has no card that would say so. */
const updatesNote = (s: AppState) => {
  const mac = s.platform === "darwin";
  if (s.update.kind === "unsupported") return mac ? "update.unsupportedMac" : "update.unsupported";
  return mac ? "s.about.updatesMac" : "s.about.updatesWin";
};

/** Behind General's Advanced fold: versions, update channel, uninstalling, security reports, the folders and the log as it grows. */
function Details({ s }: { s: AppState }) {
  const { t } = useT();
  return (
    <>
      <Versions s={s} />
      <SettingsSection title={t("s.about.updates")} description={t(updatesNote(s))}>
        <Channel s={s} />
      </SettingsSection>
      <SettingsSection title={t("s.about.uninstall")}>
        <SettingRow label={t("s.about.models")} description={t(s.platform === "darwin" ? "s.about.uninstallMac" : "s.about.uninstallWin")} />
      </SettingsSection>
      <SettingsSection title={t("s.about.support")}>
        <SettingRow
          className="lm-row--control"
          label={t("s.about.reportSecurity")}
          control={
            <Button iconLeft="shield-check" onClick={() => api.openExternal("security")}>
              {t("s.about.reportSecurity")}
            </Button>
          }
        />
      </SettingsSection>
      <Folders />
      <SettingsSection title={t("s.about.log")}>
        <div {...rowAttr("about/log")} className="sk-pad">
          <LogTail />
        </div>
      </SettingsSection>
    </>
  );
}

export function AboutContent({ s }: { s: AppState }) {
  return (
    <>
      {/* The hero only while something is moving; the other states are on the General page itself. */}
      {["checking", "downloading", "restarting"].includes(s.update.kind) ? <UpdateHero s={s} embedded /> : null}
      <HelpCard s={s} />
      <Details s={s} />
    </>
  );
}
