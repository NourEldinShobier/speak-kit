import { describe, expect, it } from "vite-plus/test";
import { decodePng } from "../../scripts/make-dev-icon.mjs";
import { DEV_APP_ICON_PNG, DEV_TRAY_ICON_PNG } from "./dev-icon-data";
import { APP_ICON_PNG, TRAY_ICON_PNG } from "./icon-data";

const decode = (b64: string) => decodePng(Buffer.from(b64, "base64")) as { w: number; h: number; px: Uint8Array };
const at = (img: { w: number; px: Uint8Array }, x: number, y: number) => [...img.px.subarray((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];

describe("dev-icon-data.ts", () => {
  it("is a 256 px icon, the base icon plus an amber badge bottom-right", () => {
    const dev = decode(DEV_APP_ICON_PNG);
    const base = decode(APP_ICON_PNG);
    expect([dev.w, dev.h]).toEqual([256, 256]);
    expect(at(dev, 8, 8)).toEqual(at(base, 8, 8));
    expect(at(dev, 128, 128)).toEqual(at(base, 128, 128));
    expect(at(dev, 150, 215).slice(0, 3)).toEqual([0xf5, 0x9e, 0x0b]);
  });

  it("badges the 32 px tray icons bottom-left and leaves the top untouched", () => {
    const dev = decode(DEV_TRAY_ICON_PNG.normal);
    const base = decode(TRAY_ICON_PNG.normal);
    expect([dev.w, dev.h]).toEqual([32, 32]);
    expect(at(dev, 16, 4)).toEqual(at(base, 16, 4));
    expect(at(dev, 5, 27).slice(0, 3)).toEqual([0xf5, 0x9e, 0x0b]);
  });
});
