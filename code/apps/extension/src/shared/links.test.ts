import { describe, expect, test } from "vitest";
import { shortcutLabel } from "./links";

describe("shortcutLabel", () => {
  test("Windows keeps Ctrl", () => expect(shortcutLabel("Ctrl+Shift+S", false)).toBe("Ctrl+Shift+S"));
  test("Mac says Cmd, like the manifest's Command+Shift+S", () => expect(shortcutLabel("Ctrl+Shift+S", true)).toBe("Cmd+Shift+S"));
});
