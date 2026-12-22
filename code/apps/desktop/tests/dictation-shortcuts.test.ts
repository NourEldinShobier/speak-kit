import { afterEach, describe, expect, it } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { launch, onMain, type Launched } from "./harness";

const running: Launched[] = [];
const start = async (dictation: object = {}) => {
  const l = await launch({ config: { setupDone: true, setupSkipped: false, dictation }, env: { SPEAKKIT_TEST: "1" } });
  running.push(l);
  await l.page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dictation" }).click();
  await l.page.getByRole("button", { name: /^More options/ }).click();
  await l.page.locator(".lm-row", { hasText: "Developer" }).getByRole("button").click(); // the shortcuts sit under More options, Developer
  await l.page.getByRole("heading", { name: "Dictation shortcut" }).waitFor();
  return l;
};
afterEach(async () => {
  await Promise.all(running.splice(0).map((l) => l.cleanup()));
});

const saved = (l: Launched) => JSON.parse(readFileSync(path.join(l.userData, "config.json"), "utf8")).dictation;
const group = (l: Launched, name: string) => l.page.getByRole("group", { name });

describe("Dictation shortcuts page", () => {
  it("shows the default rows, and no Restore default until a shortcut is changed", async () => {
    const l = await start();
    for (const t of ["Dictation shortcut", "Shortcut mode", "Paste last dictation"]) expect(await l.page.getByText(t, { exact: true }).first().isVisible()).toBe(true);
    expect(await l.page.getByRole("button", { name: "Restore the default Dictation shortcut" }).count()).toBe(0);
  });

  it("records the Paste last shortcut and shows Saved only after it is written", async () => {
    const l = await start();
    await l.page.getByRole("button", { name: "Change Paste last dictation" }).click();
    await l.page.getByText("Press the new keys").waitFor();
    await l.page.keyboard.down("F8");
    await l.page.keyboard.up("F8");
    await l.page.getByText(/Saved\./).waitFor();
    expect(saved(l).pasteLastHotkey).toBe("F8");
  });

  it("says Unsupported key, refuses a lone letter, and Escape cancels the recorder", async () => {
    const l = await start();
    await l.page.getByRole("button", { name: "Change Paste last dictation" }).click();
    await l.page.keyboard.down("Numpad1");
    await l.page.keyboard.up("Numpad1");
    await l.page.getByText("Unsupported key").waitFor();
    await l.page.keyboard.down("A");
    await l.page.keyboard.up("A");
    await l.page.getByText("Use a modifier such as Ctrl").waitFor();
    await l.page.keyboard.press("Escape");
    await l.page.getByRole("button", { name: "Change Paste last dictation" }).waitFor();
    expect(saved(l)?.pasteLastHotkey ?? "ControlLeft+AltLeft+KeyV").toBe("ControlLeft+AltLeft+KeyV");
  });

  it("refuses a shortcut that another one already uses and names it, saving nothing", async () => {
    const l = await start();
    await l.page.getByRole("button", { name: "Change Paste last dictation" }).click();
    await l.page.keyboard.down("ControlRight");
    await l.page.keyboard.up("ControlRight");
    await l.page.getByText("Right Ctrl is already the Dictation shortcut. Pick another shortcut.").waitFor();
    expect(saved(l)?.pasteLastHotkey ?? "ControlLeft+AltLeft+KeyV").toBe("ControlLeft+AltLeft+KeyV");
  });

  it("changes Paste last and enables Restore default, which puts it back", async () => {
    const l = await start();
    await l.page.getByRole("button", { name: "Change Paste last dictation" }).click();
    await l.page.keyboard.down("ControlLeft");
    await l.page.keyboard.down("ShiftLeft");
    await l.page.keyboard.down("KeyV");
    await l.page.keyboard.up("KeyV");
    await l.page.keyboard.up("ShiftLeft");
    await l.page.keyboard.up("ControlLeft");
    await l.page.getByText(/Saved\./).waitFor();
    expect(saved(l).pasteLastHotkey).toBe("ControlLeft+ShiftLeft+KeyV");
    await l.page.getByRole("button", { name: "Restore the default Paste last dictation" }).click();
    await l.page.waitForFunction(() => document.body.innerText.includes("Saved."));
    expect(saved(l).pasteLastHotkey).toBe("ControlLeft+AltLeft+KeyV");
  });

  it("changes the mode and its description, and shows the Cancel key in the hands-free modes", async () => {
    const l = await start();
    expect(await l.page.getByRole("button", { name: "Advanced shortcut options" }).count()).toBe(0);
    await l.page.getByRole("combobox", { name: "Shortcut mode" }).click();
    await l.page.getByRole("option", { name: "Hold", exact: true }).click();
    await l.page.getByText("Hold the key to talk. Let go to insert the text.").first().waitFor();
    expect(saved(l).mode).toBe("hold-only");
    await l.page.getByRole("combobox", { name: "Shortcut mode" }).click();
    await l.page.getByRole("option", { name: "Tap or hold" }).click();
    await l.page.getByText("Hold the key to talk, or tap it to start and tap again to finish.").waitFor();
    await l.page.getByText("Cancel key", { exact: true }).waitFor();
  });

  it("asks before saving Home as a shortcut and saves it after the person agrees", async () => {
    const l = await start();
    await l.page.getByRole("button", { name: "Change Paste last dictation" }).click();
    await l.page.keyboard.down("Home");
    await l.page.keyboard.up("Home");
    await l.page.getByRole("heading", { name: "This key works in every app" }).waitFor();
    await l.page.getByRole("button", { name: "Use Home" }).click();
    await l.page.getByText(/Saved\./).waitFor();
    expect(saved(l).pasteLastHotkey).toBe("Home");
  });

  it("tells the person when a clashing shortcut was cleared, and clears the notice on dismiss", async () => {
    const l = await start({ hotkey: "ControlRight", pasteLastHotkey: "ControlRight" });
    await l.page.getByText("Two shortcuts shared a key, so the extra one was cleared.").waitFor();
    await l.page.getByRole("button", { name: "Dismiss" }).click();
    await l.page.getByText("A shortcut was reset").waitFor({ state: "detached" });
    expect(saved(l).hotkey).toBe("ControlRight");
    expect(saved(l).pasteLastHotkey).toBe("ControlLeft+AltLeft+KeyV");
  });

  it("loads a file with a mouse-button shortcut and a second shortcut on the default shortcut, with no notice", async () => {
    const l = await start({ hotkey: "Mouse4", secondHotkey: "F8", mouseButton: "Mouse5" });
    expect(await group(l, "Dictation shortcut").getByText("Right Ctrl").isVisible()).toBe(true);
    expect(await l.page.getByText("A shortcut was reset").count()).toBe(0);
  });

  it("holds its layout at 960 px: no horizontal scroll, and every button stays inside its row", async () => {
    const l = await start({ pasteLastHotkey: "AltRight" });
    await onMain(l, (w) => w.setContentSize(960, 680));
    await l.page.waitForFunction(() => innerWidth === 960);
    expect(await l.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const overflow = await l.page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>(".dict-hotkey .lm-btn")].filter((b) => {
          const row = b.closest(".lm-row")!.getBoundingClientRect();
          const r = b.getBoundingClientRect();
          return r.width > 0 && (r.right > row.right || r.left < row.left);
        }).length,
    );
    expect(overflow).toBe(0);
    expect((await l.page.getByRole("button", { name: "Change Dictation shortcut" }).boundingBox())!.height).toBe(32);
  });
});
