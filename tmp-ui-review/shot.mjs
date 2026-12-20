import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const root = "D:/workspaces/speak-kit/tmp/wt/next-impl/code";
const appDir = root + "/apps/desktop";
const req = createRequire(root + "/node_modules/.pnpm/playwright-core@1.64.1/node_modules/playwright-core/package.json");
const { _electron } = req("./index.js");
const electronPath = createRequire(appDir + "/package.json")("electron");
const out = "D:/workspaces/speak-kit/tmp/wt/next-impl/tmp-ui-review";
const userData = mkdtempSync(path.join(tmpdir(), "uirev-"));
writeFileSync(path.join(userData, "config.json"), JSON.stringify({ setupDone: true, setupSkipped: false }));
const env = { ...process.env, SPEAKKIT_ENGINE: "fake", SPEAKKIT_USER_DATA: userData, SPEAKKIT_PORT: "48790", SPEAKKIT_QUIET_NOTIFY: "1" };
delete env.ELECTRON_RUN_AS_NODE;
const app = await _electron.launch({ executablePath: electronPath, args: [appDir], env });
try {
  const page = await app.firstWindow();
  const size = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => { const x = BrowserWindow.getAllWindows()[0]; x.setContentSize(w, h); }, [w, h]);
  await size(1280, 800); await page.waitForTimeout(2500);
  await page.locator("nav").getByText("Library", { exact: true }).click(); await page.waitForTimeout(800);
  await page.screenshot({ path: out + "/library.png" });
  const m = await page.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); const c = getComputedStyle(e); return { x: b.x, y: b.y, w: b.width, h: b.height, bg: c.backgroundColor, rad: c.borderRadius, font: c.fontSize + "/" + c.fontWeight }; };
    return { body: document.body.innerText.slice(0, 600), sel: ["aside", "nav", "main", ".sk-main", ".sk-panel", "[aria-current=page]", "h1"].map((s) => [s, r(s)]), win: [innerWidth, innerHeight] };
  });
  writeFileSync(out + "/m-library.json", JSON.stringify(m, null, 1));
  // settings
  const s = page.locator("nav").getByText("Settings", { exact: true }).first();
  await s.click(); await page.waitForTimeout(800);
  await page.screenshot({ path: out + "/settings.png" });
  writeFileSync(out + "/m-settings.json", JSON.stringify(await page.evaluate(() => document.body.innerText.slice(0, 800)), null, 1));
  await size(720, 520); await page.waitForTimeout(800);
  await page.screenshot({ path: out + "/narrow.png" });
} finally { await app.close(); }
