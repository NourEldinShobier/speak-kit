import { expect, it } from "vite-plus/test";
import { pickE2e } from "./test-changed.mjs";

const T = "apps/desktop/tests/";
it("maps a source folder to its end-to-end files", () => {
  expect(pickE2e(["packages/player/src/x.ts"])).toEqual([T + "reader.test.ts"]);
  expect(pickE2e(["apps/desktop/src/main/dictation/hud.ts"])).toContain(T + "dictation-output.test.ts");
});
it("shared desktop files select smoke plus shell, not everything", () => {
  const basic = [T + "shell.test.ts", T + "smoke.test.ts"];
  for (const f of ["apps/desktop/src/preload/index.ts", "apps/desktop/src/main/index.ts", T + "harness.ts"]) expect(pickE2e([f])).toEqual(basic);
});
it("a changed e2e file runs itself; docs and unrelated packages select nothing", () => {
  expect(pickE2e([T + "system.test.ts"])).toEqual([T + "system.test.ts"]);
  expect(pickE2e(["docs/a.md", "scripts/x.mjs"])).toEqual([]);
});
