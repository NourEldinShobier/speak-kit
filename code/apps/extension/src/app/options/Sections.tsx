import { Segmented, SettingRow } from "@speakkit/ui";
import { HighlightSection } from "../../features/highlight";
import { AppearsCard } from "../../features/launcher";
import { ReaderSection } from "../../features/reader";
import { ShortcutsSection, SiteRulesCards, SitesSection, type Settings } from "../../features/settings";
import { VoiceChatSection } from "../../features/voicechat";
import { VoiceSection } from "../../features/voices";
import { Card, PageHead } from "../../shared/ui";

type Common = Parameters<typeof SitesSection>[0];

/** Every options section except General, in one lazily loaded chunk. */
export default function Sections({ id, ...common }: Common & { id: string }) {
  switch (id) {
    case "launcher":
      return (
        <>
          <PageHead title="Edge launcher" desc="Where Speak Kit shows up on web pages." />
          <AppearsCard s={common.s} upd={common.upd} />
        </>
      );
    case "voice":
      return <VoiceSection {...common} />;
    case "voicechat":
      return <VoiceChatSection {...common} />;
    case "highlight":
      return <HighlightSection {...common} />;
    case "reader":
      return <ReaderSection {...common} />;
    case "shortcuts":
      return <ShortcutsSection />;
    case "sites":
      return (
        <>
          <SitesSection {...common} />
          <SiteRulesCards s={common.s} upd={common.upd} />
        </>
      );
    default:
      return null;
  }
}

const SHOW_ITEMS = [
  { id: "always", label: "Always" },
  { id: "selection", label: "On selection" },
  { id: "off", label: "Off" },
];

/** One control over the three page surfaces: the edge launcher, the selection bubble and the player. */
export function ShowCard({ settings: s, update }: { settings: Settings; update: (fn: (s: Settings) => Settings) => void }) {
  const value = s.launcher.enabled ? "always" : s.show.bubble || s.show.dock ? "selection" : "off";
  return (
    <Card title="Show on pages" id="show-h">
      <SettingRow
        label="Show Speak Kit"
        description="On selection is the calm default. Off hides everything but the toolbar icon."
        control={
          <Segmented
            label="Show Speak Kit"
            items={SHOW_ITEMS}
            value={value}
            onChange={(v) => update((x) => ({ ...x, launcher: { ...x.launcher, enabled: v === "always" }, show: { ...x.show, bubble: v !== "off", dock: v !== "off" } }))}
          />
        }
      />
    </Card>
  );
}
