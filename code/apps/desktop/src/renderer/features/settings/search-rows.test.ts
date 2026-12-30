import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { SETTING_ROWS } from "../../../shared/settings/search-rows";
import { SHORTCUT_IDS } from "../../../shared/shortcuts";

const source = readdirSync(__dirname)
  .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
  .map((f) => readFileSync(`${__dirname}/${f}`, "utf8"))
  .join("\n");

describe("setting search rows", () => {
  it("each has a row on a settings page to highlight", () => {
    const rendered = new Set([...source.matchAll(/rowAttr\("([^"]+)"\)/g)].map((m) => m[1]));
    if (source.includes("rowAttr(`shortcuts/${id}`)")) for (const id of SHORTCUT_IDS) rendered.add(`shortcuts/${id}`);
    expect(SETTING_ROWS.map((r) => r.id).filter((id) => !rendered.has(id))).toEqual([]);
  });
});
