import type { ReactNode } from "react";
import { Button, IconButton } from "@speakkit/ui";
import { ERROR_TEXT, PinkBanner, type PopupView } from "../../features/connection";
import { isMacBrowser } from "../../shared/links";
import { Foot, Msg, type MsgProps } from "./parts";
import type { PopupActions, PopupModel } from "./types";

/** The views that replace the whole body with one message and its actions. */
type MessageView = "install" | "token" | "version" | "pdf" | "unreadable" | "fileurl" | "engine-missing";

interface Footer {
  left?: string | undefined;
  right: string;
  onRight: () => void;
}
interface MessageSpec extends Omit<MsgProps, "note"> {
  /** shows the "Starting Speak Kit..." / "did not start" line under the message */
  launchNote?: boolean;
  /** replaces the default "Open app" footer */
  footer?: Footer;
}

const MESSAGES: Record<MessageView, (m: PopupModel, a: PopupActions) => MessageSpec> = {
  install: (_m, a) => ({
    icon: "download",
    title: "Install Speak Kit to listen",
    // No Mac build is published yet: say so and point at the download page instead of a Windows installer.
    body: isMacBrowser() ? "Speak Kit for Mac is not published yet. The download page shows when it is ready." : "Speak Kit reads pages aloud with a voice that runs on this computer.",
    primary: { label: isMacBrowser() ? "Open the download page" : "Download Speak Kit for Windows", onClick: a.download },
    secondary: { label: "I already installed it", onClick: a.recheck },
    launchNote: true,
    footer: { left: "Free. Works offline.", right: "Learn more", onRight: a.learn },
  }),
  token: (_m, a) => ({
    icon: "link",
    title: "Pair Speak Kit with this browser",
    body: "The pairing token no longer matches, usually after a reinstall.",
    primary: { label: "Re-pair", onClick: a.options },
    secondary: { label: "Open Speak Kit", onClick: a.openApp },
    launchNote: true,
    footer: { right: "Extension options", onRight: a.options },
  }),
  version: (_m, a) => ({
    icon: "refresh",
    title: "Speak Kit needs an update",
    body: "The extension updates itself when the app is newer. If this stays, install the latest app.",
    primary: { label: "Download the latest app", onClick: a.download },
    secondary: { label: "Check again", onClick: a.recheck },
    launchNote: true,
    footer: { right: "Troubleshooting", onRight: a.help },
  }),
  pdf: (_m, a) => ({
    icon: "file-text",
    title: "PDFs open in Chrome's viewer",
    body: "Extensions can't read it. Open the file in Speak Kit or paste its text there.",
    primary: { label: "Open Speak Kit", onClick: a.openApp },
    launchNote: true,
  }),
  unreadable: (_m, a) => ({
    icon: "lock-off",
    title: "This page can't be read",
    body: "Chrome doesn't let extensions read its own pages. Paste the text in Speak Kit instead.",
    primary: { label: "Open Speak Kit", onClick: a.openApp },
    launchNote: true,
  }),
  fileurl: (_m, a) => ({
    icon: "file-text",
    title: "This file needs permission",
    body: "Turn on “Allow access to file URLs” in the extension settings, then reload the page.",
    primary: { label: "Open extension settings", onClick: a.extSettings },
    secondary: { label: "Paste text in the app", onClick: a.openApp },
    launchNote: true,
  }),
  "engine-missing": (m, a) => ({
    icon: "alert-triangle",
    title: m.engine === "missing" ? "No voice installed yet" : "The voice engine didn't start",
    body: m.engine === "missing" ? "Open Speak Kit to download the voice. It runs on this computer." : "Open Speak Kit to repair it, or try again.",
    primary: { label: "Open Speak Kit", onClick: a.openApp },
    secondary: { label: "Check again", onClick: a.recheck },
    launchNote: true,
  }),
};

const LAUNCH_NOTE: Record<Exclude<PopupModel["launch"], "idle">, string> = {
  starting: "Starting Speak Kit...",
  failed: "Speak Kit did not start. Open it from the Start menu, or download it first.",
  checking: "Checking...",
  unchanged: "Speak Kit has not heard from the app yet. Start Speak Kit, open this extension's options page once, then try again.",
};

function LaunchNote({ launch }: { launch: PopupModel["launch"] }) {
  if (launch === "idle") return null;
  return (
    <p className="pp-launch" role="status">
      {launch === "failed" && isMacBrowser() ? "Speak Kit did not start. Open it from Launchpad or the Applications folder." : LAUNCH_NOTE[launch]}
    </p>
  );
}

const isMessageView = (view: PopupView): view is MessageView => view in MESSAGES;

/** App not running and failed reading: the pink banner over the resting transport. */
function bannerFor(m: PopupModel, a: PopupActions): { body: ReactNode; foot: ReactNode } | null {
  if (m.view !== "offline" && m.view !== "read-error") return null;
  const offline = m.view === "offline";
  const code = m.player?.error?.code;
  const unread = !code || code === "page-unreadable";
  return {
    body: (
      <>
        {offline ? (
          <PinkBanner action={m.launch === "starting" ? "Starting..." : "Open app"} onAction={a.openApp} />
        ) : (
          <PinkBanner
            title={unread ? "Speak Kit could not read this page" : "Reading stopped"}
            body={unread ? "Reload the page, then try again." : ERROR_TEXT[code]}
            action="Try again"
            variant="secondary"
            onAction={a.listenPage}
          />
        )}
        {offline && <LaunchNote launch={m.launch} />}
        {offline && (
          <Button variant="ghost" size="sm" onClick={a.download}>
            Download the app
          </Button>
        )}
        <div className="pp-transport">
          <IconButton name="rewind-backward-10" label="Back 10 seconds" disabled />
          <IconButton name="player-play" label="Play" disabled />
          <IconButton name="rewind-forward-10" label="Forward 10 seconds" disabled />
        </div>
      </>
    ),
    foot: offline ? <Foot right="Troubleshooting" onRight={a.help} /> : <Foot onRight={a.openApp} />,
  };
}

/** The body and footer for a message view; null for the views that show the player. */
export function messageFor(m: PopupModel, a: PopupActions): { body: ReactNode; foot: ReactNode } | null {
  if (!isMessageView(m.view)) return bannerFor(m, a);
  const { launchNote, footer, ...msg } = MESSAGES[m.view](m, a);
  return {
    body: <Msg {...msg} note={launchNote ? <LaunchNote launch={m.launch} /> : undefined} />,
    foot: footer ? <Foot left={footer.left} right={footer.right} onRight={footer.onRight} /> : <Foot onRight={a.openApp} />,
  };
}
