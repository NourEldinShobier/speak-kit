import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";

type Hook = (m: { date: Date; level: string; data: unknown[] }, t: unknown) => unknown;
const fake = vi.hoisted(() => {
  const file: Record<string, unknown> = {};
  return {
    file,
    log: {
      transports: { file, console: {} },
      hooks: [] as unknown[],
      errorHandler: { startCatching: () => undefined },
      error: () => undefined,
      warn: () => undefined,
      info: () => undefined,
      debug: () => undefined,
    },
  };
});
vi.mock("electron-log/main", () => ({ default: fake.log }));
const { initLog } = await import("./log");

/** What electron-log does for one message: every hook in order, then the transport. */
const send = (level: string, data: unknown[]) => {
  let m: unknown = { date: new Date("2026-01-02T03:04:05.000Z"), level, data };
  for (const h of fake.log.hooks as Hook[]) {
    m = h(m as never, fake.file);
    if (m === false) return;
  }
};

describe("initLog", () => {
  it("writes the run file named after SPEAKKIT_RUN_ID, one record per line, secrets and content blanked, a repeat counted once", async () => {
    const base = await mkdtemp(path.join(tmpdir(), "init-"));
    try {
      initLog(base, { SPEAKKIT_RUN_ID: "dev-1" });
      const pairing = "ab12cd34".repeat(8);
      send("info", [{ __evt: true, proc: "host", evt: "engine.load", ctx: { model: "small", transcript: "private words" } }]);
      send("error", [`failed with Authorization: Bearer ${pairing}`, new Error("sk-proj-AbCdEf0123456789_xyz-ABCDEF")]);
      send("warn", ["same"]);
      send("warn", ["same"]);
      await new Promise((r) => setTimeout(r, 100));
      const files = await readdir(path.join(base, "logs"));
      expect(files).toContain("run-dev-1.ndjson");
      const text = await readFile(path.join(base, "logs", "run-dev-1.ndjson"), "utf8");
      for (const secret of [pairing, "private words", "sk-proj-AbCdEf0123456789"]) expect(text).not.toContain(secret);
      const lines = text
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
      expect(lines).toHaveLength(3);
      expect(lines[0]).toMatchObject({ ts: "2026-01-02T03:04:05.000Z", level: "info", proc: "host", evt: "engine.load", ctx: { run: "dev-1", model: "small", transcript: "[redacted]" } });
      expect(lines[1]).toMatchObject({ level: "error", proc: "main", evt: "log.line", err: { name: "Error", message: "[redacted]" } });
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});
