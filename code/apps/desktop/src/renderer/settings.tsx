/**
 * Settings page registry: ONE line per settings page id in SETTINGS_PAGES below. To build one, create renderer/features/<name>/
 * (public interface in index.ts). The sidebar list lives in routes.ts. Main pages have their registry in page-registry.tsx.
 */
import { Suspense, type ComponentType } from "react";
import type { AppState, SettingsSub } from "../shared/ipc";
import { AboutPage, AccessibilityPage, BrowserPage, GeneralPage, PrivacyPage, SettingsFrame, ShortcutsPage, StoragePage, WhatsNewPage } from "./features/settings";
import { SubPage } from "./ui";
import "./settings.css";

// The sidebar has five pages; the ids that no longer have an entry open the page that took their content.
// Built once so a page never remounts when the id switches inside the same stack.
const Stack = (First: ComponentType<{ s: AppState }>, Second: ComponentType<{ s: AppState }>) =>
  function Stacked({ s }: { s: AppState }) {
    return (
      <>
        <First s={s} />
        <SubPage.Provider value={true}>
          <Second s={s} />
        </SubPage.Provider>
      </>
    );
  };
const Shortcuts = Stack(ShortcutsPage, AccessibilityPage);
const Privacy = Stack(PrivacyPage, StoragePage);
const About = Stack(AboutPage, WhatsNewPage);

const SETTINGS_PAGES: Record<SettingsSub, ComponentType<{ s: AppState }>> = {
  general: GeneralPage,
  shortcuts: Shortcuts,
  accessibility: Shortcuts,
  storage: Privacy,
  privacy: Privacy,
  browser: BrowserPage,
  whatsnew: About,
  about: About,
};

export function Settings({ s, sub }: { s: AppState; sub: SettingsSub }) {
  const Body = SETTINGS_PAGES[sub];
  return (
    <SettingsFrame s={s} sub={sub}>
      <Suspense fallback={null}>
        <Body s={s} />
      </Suspense>
    </SettingsFrame>
  );
}
