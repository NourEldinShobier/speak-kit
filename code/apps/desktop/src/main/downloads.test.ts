import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { downloadDirs, measureDownloads } from "./downloads";

const roots: string[] = [];
function dataRoot() {
  const root = mkdtempSync(path.join(tmpdir(), "sk-dl-"));
  roots.push(root);
  const put = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  put("models/onnx/model.onnx", "x".repeat(100));
  put("exports/a.wav", "x".repeat(20));
  put("IndexedDB/ocr/eng.traineddata", "x".repeat(10));
  put("library/library.json", '{"docs":1}');
  put("config.json", '{"setupDone":true}');
  put("token", "secret");
  return { root, put };
}
afterEach(() => {
  roots.splice(0).forEach((r) => rmSync(r, { recursive: true, force: true }));
});

describe("downloadDirs", () => {
  it("puts every entry under the data root, the models in their own folder", () => {
    const root = path.join(path.sep, "data", "desktop");
    expect(downloadDirs(root)).toEqual({
      models: path.join(root, "models"),
      exports: path.join(root, "exports"),
      ocr: path.join(root, "IndexedDB"),
    });
  });
});

describe("measureDownloads", () => {
  it("adds up the models and the caches", async () => {
    const { root } = dataRoot();
    expect(await measureDownloads(root)).toEqual({ modelsBytes: 100, cacheBytes: 30 });
  });
});
