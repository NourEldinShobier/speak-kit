import { EventEmitter } from "node:events";
import { describe, expect, it } from "vite-plus/test";
import { pauseMicWhileAsleep, resyncOnPower } from "./power-resync";

describe("resync on power events", () => {
  it("resyncs on lock, unlock and resume, and on nothing else", () => {
    const power = new EventEmitter();
    let n = 0;
    resyncOnPower(power, () => void n++);
    power.emit("lock-screen");
    power.emit("unlock-screen");
    power.emit("resume");
    power.emit("suspend");
    power.emit("on-battery");
    expect(n).toBe(3);
  });

  it("stops listening when told to", () => {
    const power = new EventEmitter();
    let n = 0;
    resyncOnPower(power, () => void n++)();
    power.emit("lock-screen");
    power.emit("resume");
    expect(n).toBe(0);
    expect(power.listenerCount("lock-screen") + power.listenerCount("unlock-screen") + power.listenerCount("resume")).toBe(0);
  });
});

describe("microphone while the computer sleeps", () => {
  it("is released on suspend and reopened on resume, on both systems alike", () => {
    const power = new EventEmitter();
    const log: string[] = [];
    const stop = pauseMicWhileAsleep(power, { release: () => void log.push("release"), reopen: () => void log.push("reopen") });
    power.emit("suspend");
    power.emit("lock-screen");
    power.emit("resume");
    expect(log).toEqual(["release", "reopen"]);
    stop();
    power.emit("suspend");
    expect(log).toHaveLength(2);
  });
});
