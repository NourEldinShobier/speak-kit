import { describe, expect, it } from "vite-plus/test";
import { Activity } from "./activity";

/** Runs `ms` milliseconds of one loudness in 50 ms steps. */
function setup() {
  const log: string[] = [];
  let now = 0;
  const a = new Activity((e) => log.push(e.t));
  return {
    log,
    heard: () => a.heard(now),
    sound(level: number, ms: number) {
      for (const end = now + ms; now < end;) a.tick(level, (now += 50));
    },
  };
}

describe("Activity", () => {
  it("a question and its answer: the person, thinking, the model, silence", () => {
    const t = setup();
    t.heard();
    t.sound(0, 500);
    t.heard();
    t.sound(0, 750);
    expect(t.log).toEqual(["speech-start"]);
    t.sound(0, 100);
    expect(t.log).toEqual(["speech-start", "speech-stop"]);
    t.sound(0.2, 300);
    t.sound(0, 700);
    expect(t.log).toEqual(["speech-start", "speech-stop", "audio-start", "audio-stop"]);
  });

  it("an answer that begins before the words have stopped ends the listening first", () => {
    const t = setup();
    t.heard();
    t.sound(0.2, 250);
    expect(t.log).toEqual(["speech-start", "speech-stop", "audio-start"]);
  });

  it("a click is not speech, and a short pause does not end an answer", () => {
    const t = setup();
    t.sound(0.3, 100);
    t.sound(0, 100);
    expect(t.log).toEqual([]);
    t.sound(0.3, 250);
    t.sound(0, 400);
    t.sound(0.3, 100);
    expect(t.log).toEqual(["audio-start"]);
  });

  it("talking over the model shows the person, and the model again when it goes on", () => {
    const t = setup();
    t.sound(0.3, 250);
    t.heard();
    t.sound(0.3, 900);
    expect(t.log).toEqual(["audio-start", "speech-start", "speech-stop", "audio-start"]);
  });

  it("a remark without an answer does not stay on thinking", () => {
    const t = setup();
    t.heard();
    t.sound(0, 10_000);
    expect(t.log).toEqual(["speech-start", "speech-stop"]);
    t.sound(0, 1000);
    expect(t.log).toEqual(["speech-start", "speech-stop", "response-done"]);
  });
});
