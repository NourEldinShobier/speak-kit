import { describe, expect, it } from "vite-plus/test";
import { menuMode } from "./menu";

describe("menu mode", () => {
  it("is full or rail in a wide window, and the sheet flag does nothing there", () => {
    expect(menuMode(false, true, true)).toBe("full");
    expect(menuMode(false, false, false)).toBe("rail");
  });
  it("is the rail or the sheet under 900 px, whatever the wide choice is", () => {
    expect(menuMode(true, true, false)).toBe("rail");
    expect(menuMode(true, false, true)).toBe("sheet");
  });
});
