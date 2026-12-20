import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { userDataDir } from "./user-data";

describe("userDataDir", () => {
  const appData = path.join("x", "AppData");
  it("keeps the installed app and a dev run apart", () => {
    expect(userDataDir({ env: {}, packaged: true, appData })).toBe(path.join(appData, "@speakkit", "desktop"));
    expect(userDataDir({ env: {}, packaged: false, appData })).toBe(path.join(appData, "@speakkit", "desktop-dev"));
  });
  it("lets SPEAKKIT_USER_DATA win", () => {
    expect(userDataDir({ env: { SPEAKKIT_USER_DATA: "t" }, packaged: false, appData })).toBe("t");
  });
});
